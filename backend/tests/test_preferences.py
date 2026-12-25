"""Tests for /preferences, /onboarding and the weekly goal they feed into /stats/weekly.

Settings come from model_copy, so nothing here depends on your .env; Gmail stays off
(conftest), so the email check reads the forwarding secret.
"""

from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Application, Company, Email
from app.schemas.preferences import OnboardingItem, PreferencesUpdate
from app.services.preferences import (
    effective_weekly_goal,
    onboarding_status,
    update_preferences,
)
from tests.conftest import default_user

NOW = datetime(2026, 12, 16, 12, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def known_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "weekly_goal", 35)
    monkeypatch.setattr(settings, "ghosted_after_days", 21)
    monkeypatch.setattr(settings, "classifier_confidence_threshold", 0.8)
    monkeypatch.setattr(settings, "inbound_email_secret", "secret")
    monkeypatch.setattr(settings, "ai_provider", "gemini")
    monkeypatch.setattr(settings, "gemini_api_key", "test-key")


def items(db: Session) -> dict[str, bool]:
    return {
        item.id: item.done for item in onboarding_status(db, settings, default_user(db).id).items
    }


def test_fresh_install_has_nothing_done_but_the_ai_key(db_session: Session) -> None:
    status = onboarding_status(db_session, settings, default_user(db_session).id)
    assert status.completed_at is None
    assert items(db_session) == {"email": False, "ai": True, "applications": False, "goal": False}


def test_checklist_follows_real_state(db_session: Session) -> None:
    company = Company(name="Nimbus", user_id=default_user(db_session).id)
    db_session.add_all(
        [
            Application(
                user_id=company.user_id,
                company=company,
                position="Engineer",
                applied_at=date(2026, 12, 1),
            ),
            Email(
                user_id=company.user_id,
                message_id="<a@x>",
                sender="a@nimbus.example",
                subject="Hi",
                received_at=NOW,
            ),
        ]
    )
    db_session.flush()
    update_preferences(
        db_session, settings, default_user(db_session).id, PreferencesUpdate(weekly_goal=20), NOW
    )

    assert items(db_session) == {"email": True, "ai": True, "applications": True, "goal": True}
    details = {
        item.id: item.detail
        for item in onboarding_status(db_session, settings, default_user(db_session).id).items
    }
    assert details["applications"] == "1 application tracked."
    assert details["goal"] == "20 applications a week."


def test_email_not_done_while_no_way_in(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "inbound_email_secret", "")
    db_session.add(
        Email(
            user_id=default_user(db_session).id,
            message_id="<a@x>",
            sender="a@b.example",
            subject="Hi",
            received_at=NOW,
        )
    )
    db_session.flush()

    email = onboarding_status(db_session, settings, default_user(db_session).id).items[0]

    assert email.done is False
    assert "INBOUND_EMAIL_SECRET" in email.detail  # the fix, not just the problem


def email_item(db: Session) -> OnboardingItem:
    return onboarding_status(db, settings, default_user(db).id).items[0]


def test_secret_alone_is_not_called_connected(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    # The live hosted bug: a forwarding secret but no INBOUND_EMAIL_DOMAIN means no user
    # has an address to forward to, so "Connected. Waiting…" was a false promise.
    monkeypatch.setattr(settings, "inbound_email_domain", "")
    email = email_item(db_session)
    assert email.done is False
    assert "Connected" not in email.detail
    assert email.action == "connect"


def test_forwarding_domain_points_to_the_personal_address(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "inbound_email_domain", "in.jobbear.org")
    email = email_item(db_session)
    assert email.done is False
    assert email.action == "forwarding"
    assert "forward" in email.detail.lower()


def test_gmail_offers_a_sync(db_session: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "gmail_enabled", True)
    monkeypatch.setattr("app.services.system_status.has_saved_login", lambda _path: True)
    email = email_item(db_session)
    assert email.action == "sync"
    assert "Sync now" in email.detail


def test_only_the_email_item_has_an_action(db_session: Session) -> None:
    status = onboarding_status(db_session, settings, default_user(db_session).id)
    assert [item.action is not None for item in status.items] == [True, False, False, False]


def test_goal_falls_back_to_env_until_chosen(db_session: Session) -> None:
    assert effective_weekly_goal(db_session, settings, default_user(db_session).id) == 35
    update_preferences(
        db_session, settings, default_user(db_session).id, PreferencesUpdate(weekly_goal=12), NOW
    )
    assert effective_weekly_goal(db_session, settings, default_user(db_session).id) == 12


def test_finishing_keeps_the_first_time_and_false_reopens(db_session: Session) -> None:
    first = update_preferences(
        db_session,
        settings,
        default_user(db_session).id,
        PreferencesUpdate(onboarding_completed=True),
        NOW,
    )
    later = datetime(2026, 12, 17, tzinfo=UTC)
    again = update_preferences(
        db_session,
        settings,
        default_user(db_session).id,
        PreferencesUpdate(onboarding_completed=True),
        later,
    )
    assert first.onboarding_completed_at == again.onboarding_completed_at == NOW

    reopened = update_preferences(
        db_session,
        settings,
        default_user(db_session).id,
        PreferencesUpdate(onboarding_completed=False),
        later,
    )
    assert reopened.onboarding_completed_at is None


def test_preferences_endpoints(client: TestClient) -> None:
    fresh = client.get("/preferences").json()
    assert fresh == {
        "weekly_goal": 35,
        "weekly_goal_chosen": False,
        "ghosted_after_days": 21,
        "auto_update_above": 80,
        "follow_up_after_days": 7,
        "blocked_senders": [],
        "onboarding_completed_at": None,
        "time_zone": None,
    }

    saved = client.patch("/preferences", json={"weekly_goal": 15, "onboarding_completed": True})
    assert saved.status_code == 200
    assert saved.json()["weekly_goal"] == 15
    assert saved.json()["weekly_goal_chosen"] is True
    assert saved.json()["onboarding_completed_at"] is not None

    assert client.get("/stats/weekly", params={"weeks": 1}).json()["goal"] == 15


@pytest.mark.parametrize("goal", [0, 201, -3])
def test_goal_out_of_range_is_422(client: TestClient, goal: int) -> None:
    assert client.patch("/preferences", json={"weekly_goal": goal}).status_code == 422


def test_onboarding_endpoint(client: TestClient) -> None:
    body = client.get("/onboarding").json()
    assert [item["id"] for item in body["items"]] == ["email", "ai", "applications", "goal"]


def test_new_endpoints_need_login(anon_client: TestClient) -> None:
    assert anon_client.get("/preferences").status_code == 401
    assert anon_client.patch("/preferences", json={}).status_code == 401
    assert anon_client.get("/onboarding").status_code == 401

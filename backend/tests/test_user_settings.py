"""Settings a user picks are the ones the jobs use (services/user_settings.py)."""

from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import settings
from app.integrations.classifier import ClassificationResult
from app.models import Application, ApplicationStatus, Company, Email, EmailClassification, User
from app.models.preferences import Preferences
from app.services.email_sync import sync_emails
from app.services.ghosting import mark_ghosted

NOW = datetime(2026, 12, 22, 12, 0, tzinfo=UTC)


def application(db: Session, user: User, *, quiet_days: int = 0) -> Application:
    company = Company(name="Nimbus", domain="nimbus.example", user_id=user.id)
    row = Application(
        user_id=user.id,
        company=company,
        position="Engineer",
        applied_at=date(2026, 10, 1),
        last_activity_at=NOW - timedelta(days=quiet_days),
    )
    db.add_all([company, row])
    db.commit()
    return row


def test_settings_start_at_the_server_defaults_and_are_saved_per_user(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "ghosted_after_days", 21)
    monkeypatch.setattr(settings, "classifier_confidence_threshold", 0.8)
    before = client.get("/preferences").json()
    assert (before["ghosted_after_days"], before["auto_update_above"]) == (21, 80)

    after = client.patch("/preferences", json={"ghosted_after_days": 30}).json()
    assert (after["ghosted_after_days"], after["auto_update_above"]) == (30, 80)
    after = client.patch("/preferences", json={"auto_update_above": 95}).json()
    assert (after["ghosted_after_days"], after["auto_update_above"]) == (30, 95)


@pytest.mark.parametrize(
    "body",
    [
        {"ghosted_after_days": 6},
        {"ghosted_after_days": 91},
        {"auto_update_above": 49},
        {"auto_update_above": 100},
    ],
)
def test_out_of_range_values_are_refused(client: TestClient, body: dict[str, int]) -> None:
    assert client.patch("/preferences", json=body).status_code == 422


def test_ghosting_uses_each_users_own_days(
    db_session: Session, user: User, other_user: User
) -> None:
    """20 quiet days: past the 14 one user chose, not yet the 21-day default of the other."""
    mine = application(db_session, user, quiet_days=20)
    theirs = application(db_session, other_user, quiet_days=20)
    db_session.add(Preferences(user_id=user.id, ghosted_after_days=14))
    db_session.commit()

    assert mark_ghosted(db_session, NOW, 21) == 1

    assert mine.status == ApplicationStatus.GHOSTED
    assert mine.status_events[0].note == "No response after 14 days"
    assert theirs.status == ApplicationStatus.APPLIED


def test_a_longer_wait_than_the_default_is_respected(db_session: Session, user: User) -> None:
    mine = application(db_session, user, quiet_days=30)
    db_session.add(Preferences(user_id=user.id, ghosted_after_days=60))
    db_session.commit()

    assert mark_ghosted(db_session, NOW, 21) == 0
    assert mine.status == ApplicationStatus.APPLIED


def test_sync_and_inbox_use_each_users_own_confidence(
    client: TestClient, db_session: Session, user: User, other_user: User
) -> None:
    """The AI is 85% sure. Enough at the 80% default, not for the user who asked for 95%."""
    careful, relaxed = application(db_session, user), application(db_session, other_user)
    db_session.add(Preferences(user_id=user.id, auto_update_above=95))
    for owner in (user, other_user):
        db_session.add(
            Email(
                user_id=owner.id,
                message_id=f"<{owner.id}@nimbus.example>",
                sender="jobs@nimbus.example",
                subject="Unfortunately",
                snippet="Not this time",
                received_at=NOW,
            )
        )
    db_session.commit()

    def classify(_subject: str, _body: str) -> ClassificationResult:
        return ClassificationResult(classification=EmailClassification.REJECTION, confidence=0.85)

    sync_emails(db_session, classify, threshold=0.8, now=NOW)

    assert careful.status == ApplicationStatus.APPLIED
    assert relaxed.status == ApplicationStatus.REJECTED
    assert len(client.get("/emails/review").json()) == 1  # waiting for the careful user


# --- Hosted servers -----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("billing", "domain", "hosted"),
    [(False, "", False), (True, "", True), (False, "in.jobbear.test", True)],
)
def test_billing_says_whether_the_server_is_hosted(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, billing: bool, domain: str, hosted: bool
) -> None:
    monkeypatch.setattr(settings, "billing_enabled", billing)
    monkeypatch.setattr(settings, "inbound_email_domain", domain)
    assert client.get("/billing").json()["hosted"] is hosted


def test_operator_is_the_owner_on_a_hosted_server_and_anyone_when_self_hosting(
    client: TestClient, user: User, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "admin_email", "owner@example.org")
    monkeypatch.setattr(settings, "billing_enabled", False)
    monkeypatch.setattr(settings, "inbound_email_domain", "")
    assert client.get("/billing").json()["operator"] is True
    # Hosted but not selling yet: billing says "unlimited", which must not mean "operator".
    monkeypatch.setattr(settings, "inbound_email_domain", "in.jobbear.test")
    assert client.get("/billing").json()["operator"] is False
    monkeypatch.setattr(settings, "admin_email", user.email)
    assert client.get("/billing").json()["operator"] is True


def test_only_the_owner_may_spend_a_hosted_servers_ai_quota(
    client: TestClient, user: User, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: list[int] = []

    def fake(_settings: object) -> dict[str, str]:
        calls.append(1)
        return {"id": "ai", "label": "AI model", "state": "ok", "message": "Works."}

    monkeypatch.setattr("app.api.system.run_ai_test", fake)
    monkeypatch.setattr(settings, "inbound_email_domain", "in.jobbear.test")
    monkeypatch.setattr(settings, "admin_email", "owner@example.org")
    assert client.post("/system/ai-test").status_code == 403
    assert calls == []

    monkeypatch.setattr(settings, "admin_email", user.email)
    assert client.post("/system/ai-test").status_code == 200


def test_only_the_owner_may_read_a_hosted_servers_status(
    client: TestClient, user: User, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "inbound_email_domain", "in.jobbear.test")
    monkeypatch.setattr(settings, "admin_email", "owner@example.org")
    refused = client.get("/system/status")
    assert refused.status_code == 403
    assert "checks" not in refused.json()

    monkeypatch.setattr(settings, "admin_email", user.email)
    assert client.get("/system/status").status_code == 200

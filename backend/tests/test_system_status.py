"""Tests for the status page checks (services.system_status) and GET/POST /system/*.

Settings are copied with model_copy(update=...), so no test depends on your .env. No real
AI or Google call is made: make_classifier and load_credentials are replaced with fakes.
"""

from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import Settings, settings
from app.integrations.classifier import ClassificationResult, ClassifierConfigError
from app.models import Email, EmailClassification, SyncRun
from app.services import system_status
from app.services.system_status import (
    check_ai,
    check_email_connection,
    check_last_email,
    check_last_sync,
    check_payments,
    check_review_queue,
    check_scheduler,
    get_system_status,
    run_ai_test,
)
from tests.conftest import default_user

NOW = datetime(2026, 12, 16, 12, 0, tzinfo=UTC)


def cfg(**changes: Any) -> Settings:
    base = {
        "ai_provider": "gemini",
        "gemini_api_key": "test-key",
        "anthropic_api_key": "",
        "gmail_enabled": False,
        "inbound_email_secret": "secret",
        "scheduler_enabled": False,
        "gmail_sync_interval_minutes": 60,
        "classifier_confidence_threshold": 0.8,
    }
    return settings.model_copy(update=base | changes)


def email(db: Session, received_at: datetime, **fields: Any) -> Email:
    row = Email(
        user_id=default_user(db).id,
        message_id=f"<{received_at.timestamp()}-{len(fields)}@test>",
        sender="jobs@nimbus.example",
        subject="Hello",
        received_at=received_at,
        **fields,
    )
    db.add(row)
    db.flush()
    return row


def sync_run(db: Session, finished_at: datetime, **fields: Any) -> SyncRun:
    row = SyncRun(finished_at=finished_at, processed=3, auto_updated=1, needs_review=1, **fields)
    db.add(row)
    db.flush()
    return row


# --- AI ---------------------------------------------------------------------------------


def test_ai_without_key_is_an_error_with_a_fix() -> None:
    check = check_ai(cfg(gemini_api_key=" "))
    assert check.state == "error"
    assert check.fix is not None and "GEMINI_API_KEY" in check.fix


def test_ai_with_key_is_ok_and_never_shows_the_key() -> None:
    check = check_ai(cfg(gemini_api_key="sk-very-secret"))
    assert check.state == "ok"
    # Nothing to fix, so no talk of keys or providers.
    assert check.message == "Ready to sort your email."
    assert "sk-very-secret" not in check.model_dump_json()


# --- Email connection --------------------------------------------------------------------


def test_forwarding_ready_when_gmail_is_off() -> None:
    assert check_email_connection(cfg()).state == "ok"


def test_no_way_in_is_an_error() -> None:
    check = check_email_connection(cfg(inbound_email_secret=""))
    assert check.state == "error"
    assert check.fix is not None


def test_missing_gmail_login_says_how_to_sign_in(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(system_status, "has_saved_login", lambda _path: False)

    check = check_email_connection(cfg(gmail_enabled=True))

    assert check.state == "error"
    assert check.fix is not None and "gmail_login" in check.fix


def test_saved_gmail_login_is_ok(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(system_status, "has_saved_login", lambda _path: True)
    assert check_email_connection(cfg(gmail_enabled=True)).state == "ok"


def test_status_check_never_calls_google(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    from app.integrations import gmail_client

    def boom(*_a: object, **_k: object) -> None:
        raise AssertionError("the status page must not refresh the Gmail login")

    monkeypatch.setattr(gmail_client, "load_credentials", boom)
    check = check_email_connection(
        cfg(gmail_enabled=True, google_token_path=tmp_path / "none.json")
    )
    assert check.state == "error"


# --- Last email --------------------------------------------------------------------------


def test_last_email(db_session: Session) -> None:
    assert (
        check_last_email(db_session, default_user(db_session).id, NOW).state == "warning"
    )  # none yet

    email(db_session, NOW - timedelta(days=10))
    old = check_last_email(db_session, default_user(db_session).id, NOW)
    assert (old.state, old.message) == ("warning", "Newest email arrived 10 days ago.")

    email(db_session, NOW - timedelta(hours=2))
    assert (
        check_last_email(db_session, default_user(db_session).id, NOW).message
        == "Newest email arrived 2 hours ago."
    )
    assert check_last_email(db_session, default_user(db_session).id, NOW).state == "ok"


# --- Last sync ---------------------------------------------------------------------------


def test_never_synced(db_session: Session) -> None:
    assert check_last_sync(db_session, cfg(), NOW).state == "warning"


def test_clean_sync_is_ok(db_session: Session) -> None:
    sync_run(db_session, NOW - timedelta(minutes=5))
    check = check_last_sync(db_session, cfg(), NOW)
    assert check.state == "ok"
    assert check.message == "5 minutes ago: 3 processed, 1 updated, 1 for review."


def test_latest_run_wins_and_a_fetch_error_is_an_error(db_session: Session) -> None:
    sync_run(db_session, NOW - timedelta(hours=3))
    sync_run(db_session, NOW - timedelta(minutes=1), fetch_error="Gmail is not connected")

    check = check_last_sync(db_session, cfg(), NOW)

    assert check.state == "error"
    assert "Gmail is not connected" in check.message
    assert check.fix is not None and "gmail_login" in check.fix


def test_failed_emails_are_a_warning(db_session: Session) -> None:
    sync_run(db_session, NOW - timedelta(minutes=1), errors=3, stopped_early=True)
    assert check_last_sync(db_session, cfg(), NOW).state == "warning"


def test_stale_sync_with_scheduler_on_is_a_warning(db_session: Session) -> None:
    sync_run(db_session, NOW - timedelta(hours=5))
    assert check_last_sync(db_session, cfg(scheduler_enabled=True), NOW).state == "warning"
    assert check_last_sync(db_session, cfg(scheduler_enabled=False), NOW).state == "ok"


# --- Review queue and scheduler ----------------------------------------------------------


def test_review_queue_counts_waiting_emails(db_session: Session) -> None:
    assert check_review_queue(db_session, cfg(), default_user(db_session).id).state == "ok"
    email(db_session, NOW, processed_at=NOW)  # unmatched: waits for review
    check = check_review_queue(db_session, cfg(), default_user(db_session).id)
    assert (check.state, check.message) == ("warning", "1 email waits for a decision.")


def test_scheduler_off_is_off_not_an_error() -> None:
    assert check_scheduler(cfg()).state == "off"
    assert check_scheduler(cfg(scheduler_enabled=True)).state == "ok"


SELLING: dict[str, Any] = {
    "billing_enabled": True,
    "polar_server": "production",
    "polar_access_token": "t",
    "polar_webhook_secret": "s",
    "polar_product_pass_30": "a",
    "polar_product_pass_90": "b",
    "polar_product_renew_30": "c",
    "polar_product_renew_90": "d",
}


@pytest.mark.parametrize(
    ("changes", "state"),
    [
        ({}, "ok"),
        ({"polar_product_renew_30": ""}, "ok"),
        ({"polar_server": "sandbox"}, "warning"),
        ({"polar_webhook_secret": ""}, "error"),
        ({"billing_enabled": False}, "off"),
    ],
)
def test_payments_check(changes: dict[str, Any], state: str) -> None:
    assert check_payments(cfg(**{**SELLING, **changes})).state == state


# --- The whole page ----------------------------------------------------------------------


def test_status_lists_every_check_in_order(db_session: Session) -> None:
    status = get_system_status(db_session, cfg(), NOW, default_user(db_session).id)
    assert [check.id for check in status.checks] == [
        "database",
        "ai",
        "email",
        "last_email",
        "last_sync",
        "review",
        "scheduler",
        "payments",
    ]
    assert status.checks[0].state == "ok"


def test_a_crashing_check_reports_itself_and_the_rest_still_run(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    def boom(*_a: object, **_k: object) -> None:
        raise RuntimeError("bug")

    monkeypatch.setattr(system_status, "check_scheduler", boom)

    status = get_system_status(db_session, cfg(), NOW, default_user(db_session).id)

    scheduler = next(check for check in status.checks if check.id == "scheduler")
    assert scheduler.state == "error"
    assert len(status.checks) == 8


def test_status_endpoint(client: TestClient) -> None:
    response = client.get("/system/status")
    assert response.status_code == 200
    assert len(response.json()["checks"]) == 8


def test_status_endpoint_needs_login(anon_client: TestClient) -> None:
    assert anon_client.get("/system/status").status_code == 401
    assert anon_client.post("/system/ai-test").status_code == 401


# --- AI test call ------------------------------------------------------------------------


def _classifier_returning(label: EmailClassification) -> Any:
    return lambda _settings: (
        lambda _s, _b: ClassificationResult(classification=label, confidence=0.97)
    )


def test_ai_test_ok(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        system_status,
        "make_classifier",
        _classifier_returning(EmailClassification.INTERVIEW_INVITE),
    )
    check = run_ai_test(cfg())
    assert check.state == "ok"
    assert "97%" in check.message


def test_ai_test_wrong_answer_is_a_warning(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        system_status, "make_classifier", _classifier_returning(EmailClassification.OTHER)
    )
    assert run_ai_test(cfg()).state == "warning"


@pytest.mark.parametrize("error", [ClassifierConfigError("no key"), TimeoutError("slow")])
def test_ai_test_failures_are_errors(monkeypatch: pytest.MonkeyPatch, error: Exception) -> None:
    def failing(_settings: object) -> Any:
        def classify(_s: str, _b: str) -> ClassificationResult:
            raise error

        return classify

    monkeypatch.setattr(system_status, "make_classifier", failing)
    assert run_ai_test(cfg()).state == "error"


def test_ai_test_endpoint(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        system_status,
        "make_classifier",
        _classifier_returning(EmailClassification.INTERVIEW_INVITE),
    )
    response = client.post("/system/ai-test")
    assert response.status_code == 200
    assert response.json()["state"] == "ok"

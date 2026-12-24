"""People hear about an automatic charge a week ahead, once, and only if it's coming."""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy.orm import Session

from app.config import settings
from app.integrations.renewal_email import build_renewal_reminder_email
from app.jobs import scheduler
from app.models import PassRenewal, User
from app.services.renewal_reminders import send_renewal_reminders

NOW = datetime(2026, 12, 27, 9, tzinfo=UTC)

Add = Callable[..., PassRenewal]


class Outbox:
    """Stands in for Resend: keeps what was posted, and can refuse chosen addresses."""

    def __init__(self) -> None:
        self.emails: list[dict[str, Any]] = []
        self.keys: list[str] = []
        self.refuse: set[str] = set()

    def post(self, url: str, **request: Any) -> httpx.Response:
        body = request["json"]
        refused = body["to"][0] in self.refuse
        if not refused:
            self.emails.append(body)
            self.keys.append(request["headers"]["Idempotency-Key"])
        return httpx.Response(500 if refused else 200, request=httpx.Request("POST", url))


@pytest.fixture
def outbox(monkeypatch: pytest.MonkeyPatch) -> Outbox:
    box = Outbox()
    monkeypatch.setattr(httpx, "post", box.post)
    monkeypatch.setattr(settings, "email_provider", "resend")
    monkeypatch.setattr(settings, "resend_api_key", "re_test")
    monkeypatch.setattr(settings, "app_url", "https://jobbear.test")
    return box


@pytest.fixture
def add(db_session: Session, user: User) -> Add:
    def make(days: float = 6, owner: User = user, **changes: Any) -> PassRenewal:
        fields: dict[str, Any] = {
            "user_id": owner.id,
            "provider": "polar",
            "provider_subscription_id": f"sub_{owner.id}",
            "kind": "pass_30",
            "amount": 1200,
            "currency": "usd",
            "next_charge_at": NOW + timedelta(days=days),
            "provider_updated_at": NOW - timedelta(days=20),
        }
        renewal = PassRenewal(**{**fields, **changes})
        db_session.add(renewal)
        db_session.commit()
        return renewal

    return make


def test_a_week_ahead_says_what_when_and_how_to_cancel(
    db_session: Session, outbox: Outbox, user: User, add: Add
) -> None:
    add(days=7)
    assert send_renewal_reminders(db_session, settings, NOW) == 1
    [email] = outbox.emails
    assert email["to"] == [user.email]
    assert email["subject"] == "Your JobBear pass renews on January 3, 2027"
    for part in (email["text"], email["html"]):
        assert "12.00 USD (plus tax in the US, Canada and India)" in part
        assert "January 3, 2027 at 09:00 UTC" in part
        assert "30 days" in part
        assert "https://jobbear.test/settings?tab=billing" in part


def test_a_peso_charge_has_its_tax_included(db_session: Session, outbox: Outbox, add: Add) -> None:
    add(days=7, amount=19900, currency="mxn")
    assert send_renewal_reminders(db_session, settings, NOW) == 1
    assert "199.00 MXN." in outbox.emails[0]["text"]
    assert "plus tax" not in outbox.emails[0]["text"] + outbox.emails[0]["html"]


def test_only_once_per_charge(db_session: Session, outbox: Outbox, add: Add) -> None:
    renewal = add()
    send_renewal_reminders(db_session, settings, NOW)
    assert send_renewal_reminders(db_session, settings, NOW + timedelta(hours=1)) == 0
    # The provider reports the same charge a few minutes later: still the same charge.
    renewal.next_charge_at = NOW + timedelta(days=6, minutes=5)
    db_session.commit()
    assert send_renewal_reminders(db_session, settings, NOW + timedelta(hours=2)) == 0
    # The next period's charge is a new one.
    renewal.next_charge_at = NOW + timedelta(days=36)
    db_session.commit()
    assert send_renewal_reminders(db_session, settings, NOW + timedelta(days=30)) == 1
    assert len(set(outbox.keys)) == 2


@pytest.mark.parametrize(
    "changes",
    [
        {"days": 8},
        {"days": -1},
        {"cancel_at_period_end": True},
        {"payment_failed": True},
        {"ended_at": NOW},
        {"next_charge_at": None},
    ],
    ids=["too early", "already charged", "cancelled", "failed", "ended", "no date"],
)
def test_no_email_when_no_charge_is_coming(
    db_session: Session, outbox: Outbox, add: Add, changes: dict[str, Any]
) -> None:
    add(**changes)
    assert send_renewal_reminders(db_session, settings, NOW) == 0
    assert outbox.emails == []


def test_a_failed_send_is_retried_and_does_not_stop_the_others(
    db_session: Session,
    outbox: Outbox,
    user: User,
    other_user: User,
    add: Add,
    caplog: pytest.LogCaptureFixture,
) -> None:
    add(days=3)
    add(days=6, owner=other_user)
    outbox.refuse = {user.email}
    assert send_renewal_reminders(db_session, settings, NOW) == 1
    assert user.email not in caplog.text
    outbox.refuse = set()
    assert send_renewal_reminders(db_session, settings, NOW) == 1
    assert [email["to"] for email in outbox.emails] == [[other_user.email], [user.email]]


def test_a_retry_has_the_same_content() -> None:
    """Resend refuses a repeated key with a different body, so nothing may depend on "now"."""
    kwargs: dict[str, Any] = {
        "days": 90,
        "amount": 2900,
        "currency": "usd",
        "charge_at": NOW,
        "manage_url": "https://jobbear.test/settings?tab=billing",
        "app_url": "https://jobbear.test",
    }
    assert build_renewal_reminder_email(**kwargs) == build_renewal_reminder_email(**kwargs)


def test_the_job_runs_hourly_and_only_with_billing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "billing_enabled", False)
    assert scheduler.create_scheduler().get_job("renewal_reminders") is None
    monkeypatch.setattr(settings, "billing_enabled", True)
    job = scheduler.create_scheduler().get_job("renewal_reminders")
    assert job is not None
    assert job.func is scheduler.scheduled_renewal_reminders
    assert job.trigger.interval == timedelta(hours=1)

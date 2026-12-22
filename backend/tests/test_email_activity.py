"""GET /emails/activity: every email lands in one bucket and the parts add up."""

from datetime import UTC, date, datetime, timedelta
from itertools import count

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import (
    Application,
    ApplicationStatus,
    Email,
    EmailClassification,
    EventSource,
    StatusEvent,
    User,
)
from app.schemas.email import InboundEmail
from app.services.email_activity import email_activity
from app.services.email_intake import store_inbound_email

NOW = datetime(2026, 12, 22, 12, 0, tzinfo=UTC)
ids = count(1)


def add_email(
    db: Session,
    user: User,
    *,
    age_days: float = 0,
    label: EmailClassification | None = None,
    confidence: float | None = None,
    application: Application | None = None,
    reviewed: bool = False,
    changed: bool = False,
) -> Email:
    received = NOW - timedelta(days=age_days)
    email = Email(
        user_id=user.id,
        message_id=f"activity-{next(ids)}",
        sender="Jobs <jobs@nimbus.example>",
        subject="Hello",
        received_at=received,
        classification=label,
        confidence=confidence,
        processed_at=received if label else None,
        reviewed_at=received if reviewed else None,
        application=application,
    )
    db.add(email)
    db.flush()
    if changed and application is not None:
        db.add(
            StatusEvent(
                application_id=application.id,
                email_id=email.id,
                from_status=ApplicationStatus.APPLIED,
                to_status=ApplicationStatus.OA,
                source=EventSource.EMAIL,
                occurred_at=received,
            )
        )
        db.flush()
    return email


def test_each_email_is_counted_once_where_it_ended_up(
    db_session: Session, user: User, application: Application
) -> None:
    oa, other = EmailClassification.OA_INVITE, EmailClassification.OTHER
    add_email(db_session, user, label=oa, confidence=0.95, application=application, changed=True)
    # Confirmed by the user: there is an event too, but it was their call.
    add_email(
        db_session,
        user,
        label=oa,
        confidence=0.6,
        application=application,
        changed=True,
        reviewed=True,
    )
    add_email(db_session, user, label=oa, confidence=0.5, age_days=1)  # waiting in the Inbox
    add_email(db_session, user, label=other, confidence=0.99, age_days=1)  # nothing to change
    add_email(db_session, user, age_days=2)  # not read yet

    result = email_activity(db_session, user.id, 7, NOW)

    assert (result.updated, result.asked, result.filed, result.unread) == (1, 2, 1, 1)
    assert result.received == 5
    assert [day.day for day in result.days] == [date(2026, 12, 16 + i) for i in range(7)]
    today, yesterday = result.days[-1], result.days[-2]
    assert (today.updated, today.asked, today.filed) == (1, 1, 0)
    assert (yesterday.updated, yesterday.asked, yesterday.filed) == (0, 1, 1)
    assert result.recent[0].outcome == "asked"  # newest first, then by id
    assert result.stored.emails == 5


def test_sureness_lists_only_emails_that_could_change_a_status(
    db_session: Session, user: User, application: Application
) -> None:
    oa = EmailClassification.OA_INVITE
    add_email(db_session, user, label=oa, confidence=0.8, application=application)
    add_email(db_session, user, label=oa, confidence=0.799, application=application)
    add_email(db_session, user, label=oa, confidence=0.29, application=application)
    add_email(db_session, user, label=oa, confidence=0.9)  # unmatched: always asks
    add_email(
        db_session,
        user,
        label=EmailClassification.CONFIRMATION,
        confidence=0.9,
        application=application,
    )
    assert email_activity(db_session, user.id, 30, NOW).sureness == [29, 79, 80]


def test_older_email_is_kept_but_not_in_the_period(db_session: Session, user: User) -> None:
    add_email(db_session, user, label=EmailClassification.OTHER, confidence=0.9, age_days=40)
    result = email_activity(db_session, user.id, 30, NOW)
    assert (result.received, result.recent, result.stored.emails) == (0, [], 1)


def test_another_users_email_is_never_counted(
    client: TestClient, db_session: Session, other_user: User
) -> None:
    add_email(db_session, other_user, label=EmailClassification.OTHER, confidence=0.9)
    body = client.get("/emails/activity").json()
    assert (body["received"], body["recent"], body["stored"]["emails"]) == (0, [], 0)
    assert len(body["days"]) == 30


@pytest.mark.parametrize("days", [6, 91])
def test_the_period_is_limited(client: TestClient, days: int) -> None:
    assert client.get("/emails/activity", params={"days": days}).status_code == 422


# --- Senders the user never wants read ---


@pytest.mark.parametrize(
    ("blocked", "sender", "stored"),
    [
        ("alerts@board.example", "Board <Alerts@Board.example>", False),
        ("alerts@board.example", "jobs@board.example", True),
        ("board.example", "x@mail.board.example", False),
        ("@Board.example", "x@board.example", False),
        ("board.example", "x@notboard.example", True),
    ],
)
def test_blocked_senders_are_dropped_at_intake(
    client: TestClient, db_session: Session, user: User, blocked: str, sender: str, stored: bool
) -> None:
    assert client.patch("/preferences", json={"blocked_senders": [blocked]}).status_code == 200
    payload = InboundEmail(message_id="blocked-1", sender=sender, received_at=NOW, text="Hi")
    assert (store_inbound_email(db_session, payload, user.id) is not None) is stored


def test_blocked_senders_are_tidied_and_typos_refused(client: TestClient) -> None:
    saved = client.patch(
        "/preferences",
        json={"blocked_senders": [" News@A.example ", "news@a.example", "@b.example"]},
    ).json()
    assert saved["blocked_senders"] == ["news@a.example", "b.example"]
    assert client.patch("/preferences", json={"blocked_senders": ["indeed"]}).status_code == 422
    # Refused as a whole: the saved list is untouched, and other settings leave it alone.
    after = client.patch("/preferences", json={"follow_up_after_days": 10}).json()
    assert after["blocked_senders"] == ["news@a.example", "b.example"]
    assert after["follow_up_after_days"] == 10


def test_follow_up_starts_at_a_week(client: TestClient) -> None:
    assert client.get("/preferences").json()["follow_up_after_days"] == 7

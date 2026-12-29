"""Tests for review_queue.is_settled, cleaner snippets, and the rematch script."""

from datetime import UTC, date, datetime, timedelta
from time import perf_counter
from typing import Any

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    Application,
    ApplicationStatus,
    Company,
    Email,
    EmailClassification,
    EventSource,
    StatusEvent,
)
from app.scripts.rematch_emails import rematch_emails
from app.services.email_intake import make_snippet
from app.services.review_queue import list_review_queue
from tests.conftest import default_user

NOW = datetime(2026, 12, 16, 12, 0, tzinfo=UTC)
THRESHOLD = 0.8


def email(db: Session, **fields: Any) -> Email:
    defaults: dict[str, Any] = {
        "user_id": default_user(db).id,
        "message_id": f"<{len(db.new)}-{datetime.now().timestamp()}@test>",
        "sender": "jobs@nimbus.example",
        "subject": "Update",
        "received_at": NOW - timedelta(days=30),
        "processed_at": NOW,
        "confidence": 0.95,
    }
    row = Email(**(defaults | fields))
    db.add(row)
    db.flush()
    return row


def application(
    db: Session, status: ApplicationStatus, closed_at: datetime | None = None
) -> Application:
    company = Company(name=f"Nimbus {status.value}", domain=None, user_id=default_user(db).id)
    app = Application(
        user_id=company.user_id,
        company=company,
        position="Engineer",
        applied_at=date(2026, 9, 1),
        status=status,
    )
    if closed_at is not None:
        app.status_events.append(
            StatusEvent(
                from_status=ApplicationStatus.APPLIED,
                to_status=status,
                source=EventSource.SYSTEM,
                occurred_at=closed_at,
            )
        )
    db.add(app)
    db.flush()
    return app


def queue_ids(db: Session) -> set[int]:
    return {row.id for row in list_review_queue(db, default_user(db).id, THRESHOLD)}


def test_sure_not_about_a_job_and_unmatched_leaves_the_inbox(db_session: Session) -> None:
    newsletter = email(db_session, classification=EmailClassification.OTHER)
    unsure = email(db_session, classification=EmailClassification.OTHER, confidence=0.5)
    confirmation = email(db_session, classification=EmailClassification.CONFIRMATION)
    ids = queue_ids(db_session)
    assert newsletter.id not in ids
    assert unsure.id in ids  # the AI wasn't sure: a human looks
    assert confirmation.id in ids  # a job we don't track yet: a human looks


def test_status_already_matching_needs_no_decision(db_session: Session) -> None:
    rejected = application(db_session, ApplicationStatus.REJECTED)
    same = email(db_session, classification=EmailClassification.REJECTION, application=rejected)
    assert same.id not in queue_ids(db_session)


def test_old_email_for_a_closed_application_is_history(db_session: Session) -> None:
    rejected = application(
        db_session, ApplicationStatus.REJECTED, closed_at=NOW - timedelta(days=5)
    )
    old = email(
        db_session,
        classification=EmailClassification.OA_INVITE,
        application=rejected,
        received_at=NOW - timedelta(days=40),
    )
    late = email(
        db_session,
        classification=EmailClassification.OA_INVITE,
        application=rejected,
        received_at=NOW - timedelta(days=1),
    )
    ids = queue_ids(db_session)
    assert old.id not in ids
    assert late.id in ids  # an OA invite *after* the rejection is news: ask


def test_open_application_emails_are_not_history(db_session: Session) -> None:
    applied = application(db_session, ApplicationStatus.APPLIED, closed_at=NOW)
    unsure = email(
        db_session,
        classification=EmailClassification.INTERVIEW_INVITE,
        application=applied,
        confidence=0.4,
    )
    assert unsure.id in queue_ids(db_session)


def test_snippet_drops_links() -> None:
    text = (
        "[https://cdn.example/logo.png] Hi Alex, thanks https://x.example/track?id=1 for applying."
    )
    assert make_snippet(text) == "Hi Alex, thanks for applying."


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Hi [ https://x.example/a ] there", "Hi there"),
        ("Hi   https://x.example/a ] there", "Hi there"),
        ("Hi [https://x.example/a]there", "Hi there"),
        ("Hi [https://x.example/a there", "Hi [ there"),
        ("Hi [1] there", "Hi [1] there"),
    ],
)
def test_snippet_drops_links_in_brackets(text: str, expected: str) -> None:
    assert make_snippet(text) == expected


@pytest.mark.parametrize("junk", [" ", "[", "[ ", "http://", "http://a "])
def test_snippet_stays_fast_on_long_junk(junk: str) -> None:
    started = perf_counter()
    make_snippet("[" + junk * 60_000 + "x")
    assert perf_counter() - started < 0.5


def test_rematch_links_without_touching_status(db_session: Session) -> None:
    company = Company(name="Quartz", domain="quartz.example", user_id=default_user(db_session).id)
    app = Application(
        user_id=company.user_id,
        company=company,
        position="Engineer",
        applied_at=date(2026, 9, 1),
        status=ApplicationStatus.REJECTED,
    )
    rejected_at = NOW - timedelta(days=5)  # the stray email (30 days old) predates it
    app.status_events.append(
        StatusEvent(
            from_status=ApplicationStatus.APPLIED,
            to_status=ApplicationStatus.REJECTED,
            source=EventSource.MANUAL,
            occurred_at=rejected_at,
        )
    )
    db_session.add(app)
    stray = email(
        db_session,
        sender="jobs@quartz.example",
        classification=EmailClassification.INTERVIEW_INVITE,
        snippet="[https://cdn.example/a.png] old",
        body_text="[https://cdn.example/a.png] Let's talk",
    )
    reviewed = email(db_session, sender="jobs@quartz.example", reviewed_at=NOW)

    report = rematch_emails(db_session)

    assert report.linked == 1
    assert stray.application_id == app.id
    assert stray.snippet == "Let's talk"
    assert reviewed.application_id is None  # the human's decision stands
    assert app.status == ApplicationStatus.REJECTED
    assert [event.occurred_at for event in app.status_events] == [rejected_at]


def test_rematch_dry_run_reports_but_keeps_nothing(db_session: Session) -> None:
    company = Company(name="Quartz", domain="quartz.example", user_id=default_user(db_session).id)
    db_session.add(
        Application(
            user_id=company.user_id,
            company=company,
            position="Engineer",
            applied_at=date(2026, 9, 1),
        )
    )
    email(db_session, sender="jobs@quartz.example")

    report = rematch_emails(db_session, dry_run=True)

    assert report.linked == 1
    db_session.expire_all()
    linked = db_session.scalar(
        select(func.count()).select_from(Email).where(Email.application_id.is_not(None))
    )
    assert linked == 0


def test_rematch_redates_email_events_to_the_email_time(db_session: Session) -> None:
    rejected = application(db_session, ApplicationStatus.REJECTED)
    old_email = email(db_session, received_at=NOW - timedelta(days=60), application=rejected)
    event = StatusEvent(
        application=rejected,
        from_status=ApplicationStatus.APPLIED,
        to_status=ApplicationStatus.REJECTED,
        source=EventSource.EMAIL,
        occurred_at=NOW,  # stamped with the sync's time by the old code
        email_id=old_email.id,
    )
    db_session.add(event)
    db_session.flush()

    report = rematch_emails(db_session)

    assert report.events_redated == 1
    assert event.occurred_at == old_email.received_at

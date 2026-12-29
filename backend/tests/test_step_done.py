"""A test or interview the user has done stops asking for attention.

The real case: the interview was done and the company confirmed it by email, but the application
stayed "Prepare for OA" under "Needs you", with its deadline on the calendar.
"""

from datetime import UTC, datetime, timedelta
from time import perf_counter
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.integrations.classifier import ClassificationResult
from app.models import (
    Application,
    ApplicationStatus,
    CalendarEvent,
    CalendarEventKind,
    CalendarEventState,
    Email,
    EmailClassification,
    EventSource,
    NextAction,
)
from app.services.email_applications import is_step_done
from app.services.email_sync import sync_emails
from app.services.review_queue import apply_review
from app.services.status_rules import change_status

NOW = datetime.now(UTC).replace(microsecond=0)
ASKED = NOW - timedelta(days=2)
DONE = "Thank you for completing your interview. The team will review it and get back to you."


def ask(db: Session, application: Application, status: ApplicationStatus) -> None:
    change_status(db, application, status, source=EventSource.EMAIL, occurred_at=ASKED)
    db.commit()


def make_email(
    db: Session,
    application: Application,
    body: str = DONE,
    *,
    sender: str = "Acme <jobs@acme.com>",
    at: datetime = NOW,
    linked: bool = True,
) -> Email:
    email = Email(
        user_id=application.user_id,
        application=application if linked else None,
        message_id=f"<{at.timestamp()}-{len(body)}-{sender[-9:]}",
        sender=sender,
        subject="An update",
        snippet=body[:500],
        body_text=body,
        links=[],
        received_at=at,
    )
    db.add(email)
    db.commit()
    return email


def sync(
    db: Session,
    label: EmailClassification = EmailClassification.OTHER,
    confidence: float = 1.0,
) -> None:
    result = ClassificationResult(classification=label, confidence=confidence)
    sync_emails(db, lambda _s, _t: result, threshold=0.8, now=NOW)


def on_calendar(
    db: Session, application: Application, kind: CalendarEventKind, when: datetime
) -> None:
    email = make_email(db, application, "The invitation.", at=ASKED)
    email.processed_at = ASKED
    db.add(
        CalendarEvent(
            user_id=application.user_id,
            email_id=email.id,
            kind=kind,
            state=CalendarEventState.ON_CALENDAR,
            day=when.date(),
            starts_at=when,
        )
    )
    db.commit()


@pytest.mark.parametrize(
    "text",
    [
        DONE,
        "Thanks for completing the AI interview for the Engineer role.",
        "You have successfully completed your online assessment.",
        "You\u2019ve completed the coding challenge.",
        "Your interview has been submitted.",
        "We have received your assessment.",
        "Interview completed",
        "Thank you for taking the time to interview with us.",
        "Gracias por completar la entrevista.",
        "Hemos recibido tu prueba técnica.",
    ],
)
def test_emails_that_say_it_is_done(text: str) -> None:
    assert is_step_done(Email(subject="An update", body_text=text))


@pytest.mark.parametrize(
    "text",
    [
        "Please complete your interview by Friday.",
        "Once you have completed your interview, we will review it.",
        "You have not completed your assessment yet.",
        "You haven't completed your assessment.",
        "Your interview is confirmed for Monday.",
        "Thank you for completing your application.",
        "Thank you for completing the assessment. Next, please schedule your interview.",
        "Thank you for completing your interview. You still need to take the coding test.",
        "Interview completed. When you can, now or later, please go on and book your next call.",
    ],
)
def test_emails_that_do_not(text: str) -> None:
    assert not is_step_done(Email(subject="An update", body_text=text))


@pytest.mark.parametrize("junk", ["please ", "now start ", "please complete the "])
def test_step_done_stays_fast_on_long_junk(junk: str) -> None:
    started = perf_counter()
    is_step_done(Email(subject="An update", body_text=f"{DONE} {junk * 2_000}"[:20_000]))
    assert perf_counter() - started < 0.5


@pytest.mark.parametrize("status", [ApplicationStatus.OA, ApplicationStatus.INTERVIEWING])
def test_the_step_is_done_but_the_status_stays(
    db_session: Session, application: Application, client: TestClient, status: ApplicationStatus
) -> None:
    ask(db_session, application, status)
    make_email(db_session, application)
    sync(db_session)
    assert application.next_action == NextAction.WAITING
    assert application.status == status
    assert client.get("/applications", params={"needs_you": True}).json()["total"] == 0


@pytest.mark.parametrize(
    ("changes", "confidence"),
    [
        ({"sender": "Someone <x@stranger.example>"}, 1.0),
        ({"at": ASKED - timedelta(days=1)}, 1.0),  # about an earlier round
        ({}, 0.3),  # the AI may have misread a rejection
    ],
)
def test_a_doubtful_email_changes_nothing(
    db_session: Session, application: Application, changes: dict[str, Any], confidence: float
) -> None:
    ask(db_session, application, ApplicationStatus.OA)
    make_email(db_session, application, **changes)
    sync(db_session, confidence=confidence)
    assert application.next_action == NextAction.PREPARE_OA


def test_a_coming_interview_keeps_the_step(db_session: Session, application: Application) -> None:
    ask(db_session, application, ApplicationStatus.INTERVIEWING)
    on_calendar(db_session, application, CalendarEventKind.INTERVIEW, NOW + timedelta(days=3))
    make_email(db_session, application)
    sync(db_session)
    assert application.next_action == NextAction.PREPARE_INTERVIEW


def test_a_done_test_leaves_the_calendar_and_can_come_back(
    db_session: Session, application: Application, client: TestClient
) -> None:
    ask(db_session, application, ApplicationStatus.OA)
    on_calendar(db_session, application, CalendarEventKind.ASSESSMENT, NOW + timedelta(days=2))

    def kinds() -> list[str]:
        return [event["kind"] for event in client.get("/calendar").json()["events"]]

    assert kinds() == ["ASSESSMENT"]
    url = f"/applications/{application.id}"
    assert client.patch(url, json={"next_action": "WAITING"}).status_code == 200
    assert kinds() == []
    client.patch(url, json={"next_action": "PREPARE_OA"})
    assert kinds() == ["ASSESSMENT"]


def test_an_interview_site_that_names_no_company_is_recognised(
    db_session: Session, application: Application
) -> None:
    """The site that sent the test writes again, and only one application waits on it."""
    site = "Interviews <no-reply@interviews.example>"
    ask(db_session, application, ApplicationStatus.OA)
    invite = make_email(db_session, application, "Your test.", sender=site, at=ASKED)
    invite.processed_at = invite.reviewed_at = ASKED
    db_session.commit()
    email = make_email(db_session, application, sender=site, linked=False)
    sync(db_session)
    assert email.application_id == application.id
    assert application.next_action == NextAction.WAITING


def test_linking_it_in_the_inbox_counts_too(db_session: Session, application: Application) -> None:
    ask(db_session, application, ApplicationStatus.OA)
    email = make_email(db_session, application, sender="Someone <x@stranger.example>", linked=False)
    sync(db_session)
    before = application.next_action
    apply_review(db_session, application.user_id, email.id, application_id=application.id)
    assert (before, application.next_action) == (NextAction.PREPARE_OA, NextAction.WAITING)

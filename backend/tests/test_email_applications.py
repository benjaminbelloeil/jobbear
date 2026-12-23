"""An application confirmation becomes an application by itself (services.email_applications)."""

from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations.classifier import ClassificationResult, Classifier
from app.models import (
    Application,
    ApplicationSource,
    ApplicationStatus,
    Company,
    Email,
    EmailClassification,
    EventSource,
)
from app.schemas.email import EmailSyncResult
from app.services.email_sync import sync_emails
from app.services.review_queue import list_review_queue
from tests.conftest import default_user

NOW = datetime(2026, 12, 23, 12, 0, tzinfo=UTC)
RECEIVED = NOW - timedelta(minutes=2)
BODY = (
    "Hi Sam, thank you for applying to the Backend Engineer role at Nimbus Labs in Zurich. "
    "We will review your application and get back to you."
)


def store(
    db: Session,
    *,
    subject: str = "Thank you for applying to Nimbus Labs",
    sender: str = "Nimbus Labs <no-reply@greenhouse.io>",
    body: str = BODY,
    links: list[str] | None = None,
    message_id: str = "<confirm-1@example.com>",
    received_at: datetime = RECEIVED,
) -> Email:
    email = Email(
        user_id=default_user(db).id,
        message_id=message_id,
        sender=sender,
        subject=subject,
        snippet=body[:500],
        body_text=body,
        links=links or [],
        received_at=received_at,
    )
    db.add(email)
    db.commit()
    return email


def says(
    label: EmailClassification = EmailClassification.CONFIRMATION,
    confidence: float = 0.97,
    company: str | None = "Nimbus Labs",
    position: str | None = "Backend Engineer",
    location: str | None = "Zurich",
) -> Classifier:
    return lambda _subject, _snippet: ClassificationResult(
        classification=label,
        confidence=confidence,
        company_guess=company,
        position_guess=position,
        location_guess=location,
    )


def run(db: Session, classify: Classifier) -> EmailSyncResult:
    return sync_emails(db, classify, threshold=0.8, now=NOW)


def applications(db: Session) -> list[Application]:
    return list(db.scalars(select(Application).order_by(Application.id)))


def track(
    db: Session,
    position: str,
    *,
    name: str = "Nimbus Labs",
    status: ApplicationStatus = ApplicationStatus.APPLIED,
) -> Application:
    user_id = default_user(db).id
    company = db.scalar(select(Company).where(Company.name == name)) or Company(
        name=name, user_id=user_id
    )
    application = Application(
        user_id=user_id,
        company=company,
        position=position,
        applied_at=date(2026, 12, 1),
        status=status,
    )
    db.add(application)
    db.commit()
    return application


def test_a_confirmation_adds_the_application_and_skips_the_inbox(db_session: Session) -> None:
    posting = "https://job-boards.greenhouse.io/nimbus/jobs/4412"
    email = store(db_session, links=["https://nimbus.example/about", posting])

    result = run(db_session, says())

    (application,) = applications(db_session)
    assert (result.created, result.matched, result.needs_review) == (1, 1, 0)
    assert application.company.name == "Nimbus Labs"
    assert application.position == "Backend Engineer"
    assert application.location == "Zurich"
    assert application.job_url == posting
    assert application.source == ApplicationSource.ATS
    assert application.status == ApplicationStatus.APPLIED
    assert application.applied_at == RECEIVED.date()
    assert application.last_activity_at == RECEIVED
    (event,) = application.status_events
    assert (event.from_status, event.to_status) == (None, ApplicationStatus.APPLIED)
    assert (event.source, event.email_id) == (EventSource.EMAIL, email.id)
    assert email.application_id == application.id
    assert list_review_queue(db_session, email.user_id) == []


def test_the_next_email_finds_the_application_that_was_added(db_session: Session) -> None:
    store(db_session)
    run(db_session, says())
    store(
        db_session,
        subject="Nimbus Labs: your interview",
        message_id="<invite@example.com>",
        received_at=RECEIVED + timedelta(minutes=1),
    )

    run(db_session, says(EmailClassification.INTERVIEW_INVITE))

    (application,) = applications(db_session)
    assert application.status == ApplicationStatus.INTERVIEWING


def test_two_confirmations_for_one_role_add_it_once(db_session: Session) -> None:
    store(db_session)
    store(db_session, message_id="<confirm-2@example.com>")

    assert run(db_session, says()).created == 1
    assert len(applications(db_session)) == 1


def test_an_application_added_by_hand_is_linked_not_repeated(db_session: Session) -> None:
    mine = track(db_session, "Backend Engineer (Python)")
    email = store(db_session)

    assert run(db_session, says()).created == 0
    assert email.application_id == mine.id
    assert len(applications(db_session)) == 1


def test_another_role_at_a_tracked_company_asks_instead_of_guessing(db_session: Session) -> None:
    track(db_session, "Data Analyst")
    email = store(db_session)

    assert run(db_session, says()).needs_review == 1
    assert email.application_id is None
    assert (email.company_guess, email.position_guess) == ("Nimbus Labs", "Backend Engineer")
    assert list_review_queue(db_session, email.user_id) == [email]


def test_the_role_picks_between_two_open_applications(db_session: Session) -> None:
    track(db_session, "Data Analyst")
    backend = track(db_session, "Backend Engineer")
    email = store(db_session)

    run(db_session, says())
    assert email.application_id == backend.id


def test_applying_again_after_a_rejection_is_a_new_application(db_session: Session) -> None:
    track(db_session, "Backend Engineer", status=ApplicationStatus.REJECTED)
    store(db_session)

    assert run(db_session, says()).created == 1
    assert len(db_session.scalars(select(Company)).all()) == 1


@pytest.mark.parametrize(
    "classify",
    [
        says(confidence=0.5),
        says(position=None),
        says(company=None),
        says(position="Chief Astronaut"),  # not in the email: made up
        says(company="Globex"),  # not in the email either
        says(EmailClassification.INTERVIEW_INVITE),  # maybe a recruiter you never applied to
    ],
)
def test_anything_less_than_plain_waits_in_the_inbox(
    db_session: Session, classify: Classifier
) -> None:
    store(db_session)
    result = run(db_session, classify)
    assert (result.created, result.needs_review) == (0, 1)
    assert applications(db_session) == []


@pytest.mark.parametrize(
    ("sender", "source", "domain"),
    [
        ("LinkedIn <jobs-noreply@linkedin.com>", ApplicationSource.LINKEDIN, None),
        ("Indeed <apply@indeed.com>", ApplicationSource.OTHER, None),
        (
            "Nimbus Labs <jobs@mail.nimbuslabs.com>",
            ApplicationSource.COMPANY_SITE,
            "nimbuslabs.com",
        ),
        ("Sam <sam@gmail.com>", ApplicationSource.COMPANY_SITE, None),
    ],
)
def test_source_and_company_domain_come_from_the_sender(
    db_session: Session, sender: str, source: ApplicationSource, domain: str | None
) -> None:
    store(db_session, sender=sender)
    run(db_session, says())
    (application,) = applications(db_session)
    assert application.source == source
    # Only a domain that carries the company's name is kept: later emails match on it.
    assert application.company.domain == domain


def test_deleting_an_application_does_not_send_its_email_back_to_the_inbox(
    client: TestClient, db_session: Session
) -> None:
    email = store(db_session)
    run(db_session, says())
    (application,) = applications(db_session)

    assert client.delete(f"/applications/{application.id}").status_code == 204
    db_session.expire_all()
    assert list_review_queue(db_session, email.user_id) == []


# --- "Add application" in the Inbox ---------------------------------------------------------


def test_add_application_from_the_inbox(client: TestClient, db_session: Session) -> None:
    email = store(db_session)
    run(db_session, says(EmailClassification.INTERVIEW_INVITE))

    response = client.post(
        f"/emails/{email.id}/application",
        json={
            "company": " Nimbus Labs ",
            "position": "Backend Engineer",
            "applied_at": "2026-12-10",
        },
    )

    assert response.status_code == 201
    (application,) = applications(db_session)
    assert response.json()["application_id"] == application.id
    assert application.applied_at == date(2026, 12, 10)
    # The email was an interview invite, so the new application is already there.
    assert application.status == ApplicationStatus.INTERVIEWING
    assert len(application.status_events) == 2
    assert list_review_queue(db_session, email.user_id) == []
    again = client.post(
        f"/emails/{email.id}/application", json={"company": "Nimbus Labs", "position": "X"}
    )
    assert again.status_code == 409


def test_add_application_needs_a_company_and_a_role(
    client: TestClient, db_session: Session
) -> None:
    email = store(db_session)
    response = client.post(
        f"/emails/{email.id}/application", json={"company": "  ", "position": "X"}
    )
    assert response.status_code == 422

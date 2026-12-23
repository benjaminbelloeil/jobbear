"""Email review queue: GET /emails/review, POST /emails/{id}/apply and /dismiss (4.5, 4.6)."""

from datetime import UTC, datetime, timedelta
from itertools import count

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import (
    Application,
    ApplicationStatus,
    Email,
    EmailClassification,
    EventSource,
    StatusEvent,
    User,
)
from app.services.status_rules import change_status
from tests.conftest import default_user

THRESHOLD = settings.classifier_confidence_threshold
BASE_TIME = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)
_message_numbers = count()


def make_email(
    db: Session,
    *,
    application: Application | None = None,
    confidence: float | None = None,
    classification: EmailClassification | None = None,
    hours: int = 0,
    reviewed: bool = False,
) -> Email:
    """Save an email received `hours` after BASE_TIME, with a unique Message-ID."""
    email = Email(
        user_id=default_user(db).id,
        application=application,
        message_id=f"<review-{next(_message_numbers)}@test>",
        sender="Recruiter <jobs@acme.com>",
        subject="About your application",
        received_at=BASE_TIME + timedelta(hours=hours),
        classification=classification,
        confidence=confidence,
        reviewed_at=BASE_TIME if reviewed else None,
    )
    db.add(email)
    db.flush()
    return email


def count_events(db: Session, application: Application) -> int:
    stmt = select(func.count()).where(StatusEvent.application_id == application.id)
    return db.scalar(stmt) or 0


def queue_ids(client: TestClient) -> list[int]:
    response = client.get("/emails/review")
    assert response.status_code == 200
    return [item["id"] for item in response.json()]


# --- GET /emails/review ---------------------------------------------------------------


def test_unmatched_email_is_in_the_queue(client: TestClient, db_session: Session) -> None:
    email = make_email(db_session, confidence=0.95)
    assert queue_ids(client) == [email.id]


def test_low_confidence_matched_email_is_in_the_queue(
    client: TestClient, db_session: Session, application: Application
) -> None:
    email = make_email(db_session, application=application, confidence=THRESHOLD - 0.01)
    assert queue_ids(client) == [email.id]


def test_matched_email_without_confidence_is_in_the_queue(
    client: TestClient, db_session: Session, application: Application
) -> None:
    # NULL < threshold is NULL in SQL, so a plain `confidence < x` filter would drop it.
    email = make_email(db_session, application=application, confidence=None)
    assert queue_ids(client) == [email.id]


@pytest.mark.parametrize("confidence", [THRESHOLD, 1.0])
def test_confident_matched_email_is_not_in_the_queue(
    client: TestClient, db_session: Session, application: Application, confidence: float
) -> None:
    # Exactly at the threshold counts as confident, like should_auto_update.
    make_email(db_session, application=application, confidence=confidence)
    assert queue_ids(client) == []


def test_confident_email_whose_status_change_was_refused_is_in_the_queue(
    client: TestClient, db_session: Session, application: Application
) -> None:
    # The sync saw a confident OFFER but wrote no event (the transition was refused).
    email = make_email(
        db_session,
        application=application,
        confidence=0.95,
        classification=EmailClassification.OFFER,
    )
    assert queue_ids(client) == [email.id]


def test_confident_email_with_its_status_event_is_not_in_the_queue(
    client: TestClient, db_session: Session, application: Application
) -> None:
    # The sync auto-applied it: the event linked to the email proves it acted.
    email = make_email(
        db_session,
        application=application,
        confidence=0.95,
        classification=EmailClassification.OA_INVITE,
    )
    event = change_status(db_session, application, ApplicationStatus.OA, EventSource.EMAIL)
    event.email_id = email.id
    db_session.flush()
    assert queue_ids(client) == []


@pytest.mark.parametrize(
    "classification", [EmailClassification.CONFIRMATION, EmailClassification.OTHER]
)
def test_confident_email_without_a_status_label_is_not_in_the_queue(
    client: TestClient,
    db_session: Session,
    application: Application,
    classification: EmailClassification,
) -> None:
    # Nothing to change, so no event is expected and nothing to ask about.
    make_email(db_session, application=application, confidence=0.95, classification=classification)
    assert queue_ids(client) == []


def test_reviewed_emails_are_not_in_the_queue(
    client: TestClient, db_session: Session, application: Application
) -> None:
    make_email(db_session, reviewed=True)
    make_email(db_session, application=application, confidence=0.1, reviewed=True)
    assert queue_ids(client) == []


def test_queue_is_newest_first(client: TestClient, db_session: Session) -> None:
    old = make_email(db_session, hours=0)
    new = make_email(db_session, hours=5)
    middle = make_email(db_session, hours=2)
    assert queue_ids(client) == [new.id, middle.id, old.id]


# --- POST /emails/{id}/apply -----------------------------------------------------------


def test_apply_with_status_writes_one_email_event_linked_to_the_email(
    client: TestClient, db_session: Session, application: Application
) -> None:
    email = make_email(
        db_session,
        application=application,
        confidence=0.6,
        classification=EmailClassification.OA_INVITE,
    )

    response = client.post(f"/emails/{email.id}/apply", json={"to_status": "OA"})

    assert response.status_code == 200
    assert response.json()["reviewed_at"] is not None
    db_session.refresh(application)
    assert application.status == ApplicationStatus.OA
    events = list(
        db_session.scalars(select(StatusEvent).where(StatusEvent.application_id == application.id))
    )
    assert len(events) == 1
    assert events[0].source == EventSource.EMAIL
    assert events[0].email_id == email.id
    assert events[0].from_status == ApplicationStatus.APPLIED
    assert events[0].to_status == ApplicationStatus.OA
    assert queue_ids(client) == []


def test_apply_links_an_unmatched_email(
    client: TestClient, db_session: Session, application: Application
) -> None:
    email = make_email(db_session, confidence=0.9)

    response = client.post(
        f"/emails/{email.id}/apply",
        json={"application_id": application.id, "to_status": "REJECTED"},
    )

    assert response.status_code == 200
    assert response.json()["application_id"] == application.id
    db_session.refresh(application)
    assert application.status == ApplicationStatus.REJECTED
    assert count_events(db_session, application) == 1


def test_apply_without_status_only_links_and_reviews(
    client: TestClient, db_session: Session, application: Application
) -> None:
    email = make_email(db_session, classification=EmailClassification.CONFIRMATION)

    response = client.post(f"/emails/{email.id}/apply", json={"application_id": application.id})

    assert response.status_code == 200
    assert response.json()["application_id"] == application.id
    assert response.json()["reviewed_at"] is not None
    db_session.refresh(application)
    assert application.status == ApplicationStatus.APPLIED
    assert count_events(db_session, application) == 0


def test_apply_can_correct_a_wrong_match(
    client: TestClient, db_session: Session, application: Application
) -> None:
    other = Application(
        user_id=application.user_id,
        company=application.company,
        position="Data Engineer",
        status=ApplicationStatus.APPLIED,
        next_action=application.next_action,
        applied_at=application.applied_at,
    )
    db_session.add(other)
    db_session.flush()
    email = make_email(db_session, application=application, confidence=0.3)

    response = client.post(
        f"/emails/{email.id}/apply", json={"application_id": other.id, "to_status": "OA"}
    )

    assert response.status_code == 200
    assert response.json()["application_id"] == other.id
    assert count_events(db_session, other) == 1
    assert count_events(db_session, application) == 0


def test_apply_twice_returns_409_and_writes_no_second_event(
    client: TestClient, db_session: Session, application: Application
) -> None:
    email = make_email(db_session, application=application, confidence=0.5)
    first = client.post(f"/emails/{email.id}/apply", json={"to_status": "INTERVIEWING"})
    assert first.status_code == 200

    # A double-click, even with a different status, changes nothing.
    second = client.post(f"/emails/{email.id}/apply", json={"to_status": "REJECTED"})

    assert second.status_code == 409
    db_session.refresh(application)
    assert application.status == ApplicationStatus.INTERVIEWING
    assert count_events(db_session, application) == 1


def test_apply_invalid_transition_returns_422_and_changes_nothing(
    client: TestClient, db_session: Session, application: Application
) -> None:
    email = make_email(db_session, application=application, confidence=0.5)

    # APPLIED -> ACCEPTED skips the offer, which the transition rules forbid.
    response = client.post(f"/emails/{email.id}/apply", json={"to_status": "ACCEPTED"})

    assert response.status_code == 422
    db_session.refresh(application)
    assert application.status == ApplicationStatus.APPLIED
    assert count_events(db_session, application) == 0
    assert queue_ids(client) == [email.id]


def test_apply_unmatched_email_without_application_returns_422(
    client: TestClient, db_session: Session
) -> None:
    email = make_email(db_session)

    response = client.post(f"/emails/{email.id}/apply", json={"to_status": "OA"})

    assert response.status_code == 422
    assert queue_ids(client) == [email.id]


def test_apply_unknown_email_returns_404(client: TestClient) -> None:
    response = client.post("/emails/999999/apply", json={"to_status": "OA"})
    assert response.status_code == 404


def test_apply_unknown_application_returns_404(client: TestClient, db_session: Session) -> None:
    email = make_email(db_session)

    response = client.post(f"/emails/{email.id}/apply", json={"application_id": 999999})

    assert response.status_code == 404
    assert queue_ids(client) == [email.id]


def test_apply_rejects_an_unknown_status(
    client: TestClient, db_session: Session, application: Application
) -> None:
    email = make_email(db_session, application=application, confidence=0.5)
    response = client.post(f"/emails/{email.id}/apply", json={"to_status": "HIRED"})
    assert response.status_code == 422


# --- POST /emails/{id}/dismiss ---------------------------------------------------------


def test_dismiss_sets_reviewed_at_and_nothing_else(
    client: TestClient, db_session: Session, application: Application
) -> None:
    email = make_email(
        db_session,
        application=application,
        confidence=0.4,
        classification=EmailClassification.REJECTION,
    )

    response = client.post(f"/emails/{email.id}/dismiss")

    assert response.status_code == 200
    body = response.json()
    assert body["reviewed_at"] is not None
    assert body["application_id"] == application.id
    assert body["classification"] == "REJECTION"
    assert body["confidence"] == 0.4
    db_session.refresh(application)
    assert application.status == ApplicationStatus.APPLIED
    assert count_events(db_session, application) == 0
    assert queue_ids(client) == []


def test_dismiss_twice_returns_409(client: TestClient, db_session: Session) -> None:
    email = make_email(db_session)
    assert client.post(f"/emails/{email.id}/dismiss").status_code == 200
    assert client.post(f"/emails/{email.id}/dismiss").status_code == 409


def test_dismiss_unknown_email_returns_404(client: TestClient) -> None:
    assert client.post("/emails/999999/dismiss").status_code == 404


def test_the_whole_email_can_be_read(client: TestClient, db_session: Session) -> None:
    email = make_email(db_session)
    email.body_text = "Hi Alex,\n\n" + "Thanks for your time. " * 60 + "\n\nWe chose someone else."
    db_session.commit()

    response = client.get(f"/emails/{email.id}/body")

    assert response.status_code == 200
    assert response.json() == {"body_text": email.body_text}


def test_someone_elses_email_cannot_be_read(client: TestClient, db_session: Session) -> None:
    other = User(email="other@example.com")
    db_session.add(other)
    db_session.flush()
    email = make_email(db_session)
    email.user_id = other.id
    db_session.commit()

    assert client.get(f"/emails/{email.id}/body").status_code == 404
    assert client.get("/emails/999999/body").status_code == 404

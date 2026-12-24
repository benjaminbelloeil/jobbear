"""Undoing a status change that was wrong (services.status_undo).

Through the API wherever the user would notice: the status, the history, the stats, the inbox.
"""

from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.integrations.classifier import ClassificationResult
from app.models import (
    Application,
    ApplicationStatus,
    Email,
    EmailClassification,
    EventSource,
    StatusEvent,
    User,
)
from app.services.email_sync import sync_emails
from app.services.ghosting import mark_ghosted
from app.services.review_queue import list_review_queue
from app.services.status_rules import change_status

NOW = datetime.now(UTC).replace(microsecond=0)
APPLIED_AT = NOW - timedelta(days=10)
REPLIED_AT = NOW - timedelta(days=2)


@pytest.fixture
def tracked(db_session: Session, application: Application) -> Application:
    """The usual application, with the first event the create endpoint would have written."""
    application.applied_at = APPLIED_AT.date()
    application.last_activity_at = APPLIED_AT
    application.status_events.append(
        StatusEvent(
            to_status=ApplicationStatus.APPLIED, source=EventSource.MANUAL, occurred_at=APPLIED_AT
        )
    )
    db_session.commit()
    return application


def move(client: TestClient, application: Application, to_status: str) -> None:
    response = client.post(f"/applications/{application.id}/status", json={"to_status": to_status})
    assert response.status_code == 200, response.text


def history(client: TestClient, application: Application) -> list[dict[str, Any]]:
    events: list[dict[str, Any]] = client.get(f"/applications/{application.id}/events").json()
    return events


def undo(client: TestClient, application: Application, event_id: int) -> Any:
    return client.post(f"/applications/{application.id}/events/{event_id}/undo")


def undo_last(client: TestClient, application: Application) -> dict[str, Any]:
    """Undo the change added last, like the button does. Returns the application."""
    undone = {event["undoes_id"] for event in history(client, application)}
    standing = [
        event["id"]
        for event in history(client, application)
        if event["undoes_id"] is None and event["id"] not in undone
    ]
    response = undo(client, application, max(standing))
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


def receive(
    db: Session,
    label: EmailClassification = EmailClassification.REJECTION,
    *,
    confidence: float = 0.9,
    received_at: datetime = REPLIED_AT,
) -> Email:
    """An email from the company, sorted by the sync with a fixed answer from the "AI"."""
    email = Email(
        user_id=db.scalars(select(User.id)).one(),
        message_id=f"<{received_at.timestamp()}-{label}@acme.com>",
        sender="Acme Recruiting <jobs@acme.com>",
        subject="Backend Engineer at Acme",
        snippet="An update.",
        received_at=received_at,
    )
    db.add(email)
    db.commit()
    sync(db, label, confidence)
    return email


def sync(db: Session, label: EmailClassification, confidence: float = 0.9) -> int:
    answer = ClassificationResult(classification=label, confidence=confidence)
    return sync_emails(db, lambda _s, _t: answer, threshold=0.8, now=NOW).processed


# --- The status and the history ---


def test_a_wrong_ai_rejection_goes_back_to_applied(
    client: TestClient, db_session: Session, tracked: Application
) -> None:
    email = receive(db_session)
    assert tracked.status == ApplicationStatus.REJECTED

    body = undo_last(client, tracked)

    assert (body["status"], body["next_action"]) == ("APPLIED", "WAITING")
    created, rejected, undone = history(client, tracked)
    assert created["undoes_id"] is None
    # What happened stays as it was, and the undo is a row of its own.
    assert (rejected["from_status"], rejected["to_status"]) == ("APPLIED", "REJECTED")
    assert (rejected["source"], rejected["undoes_id"]) == ("EMAIL", None)
    assert (undone["from_status"], undone["to_status"]) == ("REJECTED", "APPLIED")
    assert (undone["source"], undone["undoes_id"]) == ("MANUAL", rejected["id"])
    # The email is still the one behind the change that was undone.
    assert db_session.get_one(StatusEvent, rejected["id"]).email_id == email.id


@pytest.mark.parametrize("status", ["OA", "INTERVIEWING", "OFFER", "REJECTED", "GHOSTED"])
def test_every_way_out_of_applied_can_be_undone(
    client: TestClient, tracked: Application, status: str
) -> None:
    move(client, tracked, status)
    assert undo_last(client, tracked)["status"] == "APPLIED"


def test_a_double_click_undoes_one_change_not_two(client: TestClient, tracked: Application) -> None:
    move(client, tracked, "OA")
    move(client, tracked, "REJECTED")
    rejected = history(client, tracked)[-1]["id"]

    assert undo(client, tracked, rejected).status_code == 200
    again = undo(client, tracked, rejected)

    assert (again.status_code, again.json()["detail"]) == (409, "This change was already undone.")
    assert tracked.status == ApplicationStatus.OA


def test_only_the_latest_change_and_never_the_first_event(
    client: TestClient, tracked: Application
) -> None:
    move(client, tracked, "OA")
    move(client, tracked, "REJECTED")
    created, assessed, _rejected = history(client, tracked)

    assert undo(client, tracked, assessed["id"]).status_code == 409
    assert undo(client, tracked, created["id"]).status_code == 409
    assert tracked.status == ApplicationStatus.REJECTED
    assert len(history(client, tracked)) == 3


def test_changes_can_be_undone_one_after_the_other(
    client: TestClient, tracked: Application
) -> None:
    move(client, tracked, "OA")
    move(client, tracked, "REJECTED")

    assert undo_last(client, tracked)["status"] == "OA"
    assert undo_last(client, tracked)["status"] == "APPLIED"
    # An undo is not a change to undo: nothing is left.
    undo_row = history(client, tracked)[-1]["id"]
    assert undo(client, tracked, undo_row).status_code == 409


def test_the_latest_change_is_the_one_added_last_not_the_newest_date(
    client: TestClient, db_session: Session, tracked: Application
) -> None:
    """An email's change is dated when the email came, which can be before an older change."""
    move(client, tracked, "OA")  # dated now
    receive(db_session, received_at=REPLIED_AT)  # two days earlier, applied after it
    assert tracked.status == ApplicationStatus.REJECTED
    assert undo_last(client, tracked)["status"] == "OA"


def test_an_event_of_another_application_or_user_is_not_found(
    client: TestClient, db_session: Session, tracked: Application, other_user: User
) -> None:
    move(client, tracked, "REJECTED")
    rejected = history(client, tracked)[-1]["id"]
    second = Application(
        user_id=tracked.user_id,
        company_id=tracked.company_id,
        position="Other",
        applied_at=date(2026, 10, 1),
    )
    db_session.add(second)
    db_session.commit()
    assert undo(client, second, rejected).status_code == 404
    assert undo(client, tracked, 999_999).status_code == 404

    tracked.user_id = other_user.id
    db_session.commit()
    assert undo(client, tracked, rejected).status_code == 404
    assert tracked.status == ApplicationStatus.REJECTED


def test_the_database_refuses_a_second_undo_of_the_same_change(
    client: TestClient, db_session: Session, tracked: Application
) -> None:
    move(client, tracked, "REJECTED")
    undo_last(client, tracked)
    row = history(client, tracked)[-1]
    db_session.add(
        StatusEvent(
            application_id=tracked.id,
            to_status=ApplicationStatus.APPLIED,
            source=EventSource.MANUAL,
            undoes_id=row["undoes_id"],
        )
    )
    with pytest.raises(IntegrityError):
        db_session.flush()


def test_an_application_with_an_undo_can_be_deleted(
    client: TestClient, tracked: Application
) -> None:
    move(client, tracked, "REJECTED")
    undo_last(client, tracked)
    assert client.delete(f"/applications/{tracked.id}").status_code == 204


# --- The stats ---


def test_an_undone_reply_is_in_no_rate(
    client: TestClient, db_session: Session, tracked: Application
) -> None:
    resume = client.post(
        "/resumes",
        data={"name": "Backend"},
        files={"file": ("cv.pdf", b"%PDF-1.4 test", "application/pdf")},
    )
    assert resume.status_code == 201, resume.text
    tracked.resume_id = resume.json()["id"]
    db_session.commit()
    receive(db_session, EmailClassification.INTERVIEW_INVITE)
    assert client.get("/stats/summary").json()["interview_rate"] == 1.0

    undo_last(client, tracked)

    summary = client.get("/stats/summary").json()
    assert (summary["response_rate"], summary["interview_rate"]) == (0.0, 0.0)
    assert summary["avg_days_to_first_response"] is None
    assert all(
        (row["response_rate"], row["interview_rate"]) == (0.0, 0.0)
        for row in client.get("/stats/sources").json()
    )
    (version,) = client.get("/resumes").json()
    assert (version["applications"], version["replies"], version["interviews"]) == (1, 0, 0)


def test_the_undo_row_itself_is_not_a_reply(client: TestClient, tracked: Application) -> None:
    """Undoing the rejection writes "back to OA", and OA is a status that counts as a reply."""
    move(client, tracked, "OA")
    move(client, tracked, "REJECTED")
    undo_last(client, tracked)
    summary = client.get("/stats/summary").json()
    assert (summary["response_rate"], summary["oa_rate"]) == (1.0, 1.0)  # the test was real

    undo_last(client, tracked)
    summary = client.get("/stats/summary").json()
    assert (summary["response_rate"], summary["oa_rate"]) == (0.0, 0.0)


def test_a_real_reply_after_an_undo_counts(
    client: TestClient, db_session: Session, tracked: Application
) -> None:
    receive(db_session, received_at=NOW - timedelta(days=5))
    undo_last(client, tracked)
    receive(db_session, EmailClassification.OA_INVITE, received_at=REPLIED_AT)

    summary = client.get("/stats/summary").json()
    assert (summary["response_rate"], summary["oa_rate"]) == (1.0, 1.0)
    assert summary["avg_days_to_first_response"] == 8.0


# --- Last activity, and the ghosting job that reads it ---


def test_last_activity_goes_back_to_before_the_change(
    client: TestClient, db_session: Session, tracked: Application
) -> None:
    receive(db_session)
    assert tracked.last_activity_at == REPLIED_AT
    undo_last(client, tracked)
    assert tracked.last_activity_at == APPLIED_AT


def test_undoing_ghosted_lasts_longer_than_one_night(
    client: TestClient, db_session: Session, tracked: Application
) -> None:
    quiet_since = NOW - timedelta(days=40)
    tracked.last_activity_at = tracked.status_events[0].occurred_at = quiet_since
    db_session.commit()
    assert mark_ghosted(db_session, NOW, 21) == 1

    assert undo_last(client, tracked)["status"] == "APPLIED"

    assert mark_ghosted(db_session, NOW + timedelta(days=1), 21) == 0
    assert mark_ghosted(db_session, NOW + timedelta(days=22), 21) == 1


def test_an_imported_history_does_not_look_active_today(
    client: TestClient, db_session: Session, tracked: Application
) -> None:
    """The Notion import stamps its steps with the day of the import, not when they happened."""
    change_status(db_session, tracked, ApplicationStatus.OA, EventSource.SYSTEM)
    db_session.commit()
    move(client, tracked, "REJECTED")
    undo_last(client, tracked)
    assert tracked.last_activity_at == APPLIED_AT


# --- The email that was read wrong ---


def test_the_same_email_is_not_applied_or_asked_about_again(
    client: TestClient, db_session: Session, tracked: Application, user: User
) -> None:
    receive(db_session, confidence=0.9)
    undo_last(client, tracked)

    assert sync(db_session, EmailClassification.REJECTION) == 0
    assert tracked.status == ApplicationStatus.APPLIED
    assert list_review_queue(db_session, user.id, 0.8) == []
    # Asking for more certainty after a mistake must not bring the mistake back.
    assert list_review_queue(db_session, user.id, 0.95) == []


def test_mail_from_before_the_undo_is_still_read(
    client: TestClient, db_session: Session, tracked: Application
) -> None:
    """A real rejection, a wrong interview undone today, and an offer that came in between.

    The offer is newer than the rejection, so it is news, not history.
    """
    receive(db_session, received_at=NOW - timedelta(days=6))
    move(client, tracked, "INTERVIEWING")
    assert undo_last(client, tracked)["status"] == "REJECTED"
    offer = Email(
        user_id=tracked.user_id,
        application=tracked,
        message_id="<offer@acme.com>",
        sender="Acme Recruiting <jobs@acme.com>",
        subject="Your offer",
        received_at=REPLIED_AT,
    )
    db_session.add(offer)
    db_session.commit()
    sync(db_session, EmailClassification.OFFER)
    assert tracked.status == ApplicationStatus.OFFER

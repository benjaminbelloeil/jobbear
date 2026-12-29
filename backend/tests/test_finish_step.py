"""An application that still needs finishing stays visible after its email is handled.

The real case: a confirmation added the application, then a second email asked to complete the
candidate profile. Once that email left the Inbox, the application read "Applied, waiting" like
two hundred others, and nothing was on the calendar.
"""

from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.integrations.classifier import ClassificationResult
from app.models import (
    Application,
    ApplicationStatus,
    Email,
    EmailClassification,
    EventSource,
    NextAction,
)
from app.models.preferences import Preferences
from app.services.calendar import read_calendar
from app.services.email_applications import is_unfinished
from app.services.email_sync import sync_emails
from app.services.status_rules import change_status

NOW = datetime.now(UTC).replace(microsecond=0)
UNFINISHED = "Thank you for your interest. Please complete your application here."
RECEIVED = "Thank you for applying. We have received your application and will review it."


def deliver(
    db: Session,
    application: Application,
    body: str,
    *,
    sender: str = "Acme <jobs@acme.com>",
    at: datetime = NOW,
    label: EmailClassification = EmailClassification.CONFIRMATION,
    linked: bool = True,
) -> Email:
    """An email about `application`, read by a very sure AI."""
    email = Email(
        user_id=application.user_id,
        application=application if linked else None,
        message_id=f"<{at.timestamp()}-{len(body)}@acme.com>",
        sender=sender,
        subject="Your application",
        snippet=body[:500],
        body_text=body,
        links=[],
        received_at=at,
    )
    db.add(email)
    db.commit()
    result = ClassificationResult(
        classification=label, confidence=1.0, company_guess="Zephyr", position_guess="Engineer"
    )
    sync_emails(db, lambda _s, _t: result, threshold=0.8, now=at)
    return email


def finish_items(client: TestClient) -> list[dict[str, Any]]:
    events = client.get("/calendar").json()["events"]
    return [event for event in events if event["kind"] == "APPLICATION"]


# --- Which emails ask for it ---


@pytest.mark.parametrize(
    "text",
    [
        "Please complete your candidate profile to move forward.",
        "To continue with your application, please complete your profile.",
        "Your application needs one more step: finish your profile.",
        "Complete your profile so that we can consider your application.",
    ],
)
def test_a_profile_the_application_needs_counts(text: str) -> None:
    assert is_unfinished(Email(subject="Next step", body_text=text))


@pytest.mark.parametrize(
    "text",
    [
        "Complete your profile to hear about more jobs.",
        "Thank you for completing your profile. Your application is with the team.",
        "Once you complete your profile, your application is reviewed.",
        "We received your application. Follow us to see our company profile.",
    ],
)
def test_other_profiles_do_not(text: str) -> None:
    assert not is_unfinished(Email(subject="News", body_text=text))


# --- The next step ---


def test_the_application_says_it_needs_finishing(
    db_session: Session, application: Application
) -> None:
    deliver(db_session, application, UNFINISHED)
    assert application.next_action == NextAction.FINISH_APPLICATION
    assert application.status == ApplicationStatus.APPLIED


def test_a_stranger_cannot_set_it(db_session: Session, application: Application) -> None:
    deliver(db_session, application, UNFINISHED, sender="x@stranger.example")
    assert application.next_action == NextAction.WAITING


def test_an_application_that_moved_on_keeps_its_step(
    db_session: Session, application: Application
) -> None:
    change_status(db_session, application, ApplicationStatus.OA, EventSource.MANUAL)
    deliver(db_session, application, UNFINISHED)
    assert application.next_action == NextAction.PREPARE_OA


@pytest.mark.parametrize(
    ("later", "step"),
    [
        # Hiring tools send the receipt for the form next to the request for the rest.
        (timedelta(minutes=2), NextAction.FINISH_APPLICATION),
        (timedelta(days=1), NextAction.WAITING),
    ],
)
def test_a_receipt_clears_it_only_when_it_came_well_after(
    db_session: Session, application: Application, later: timedelta, step: NextAction
) -> None:
    asked = NOW - timedelta(days=2)
    deliver(db_session, application, UNFINISHED, at=asked)
    deliver(db_session, application, RECEIVED, at=asked + later)
    assert application.next_action == step


def test_a_strangers_receipt_does_not_clear_it(
    db_session: Session, application: Application
) -> None:
    deliver(db_session, application, UNFINISHED, at=NOW - timedelta(days=2))
    deliver(db_session, application, RECEIVED, sender="x@stranger.example")
    assert application.next_action == NextAction.FINISH_APPLICATION


# --- The Inbox ---


@pytest.mark.parametrize(
    ("finished", "step"), [(False, "FINISH_APPLICATION"), (True, "WAITING"), (None, "WAITING")]
)
def test_adding_from_the_inbox_asks_whether_it_is_finished(
    client: TestClient,
    db_session: Session,
    application: Application,
    finished: bool | None,
    step: str,
) -> None:
    email = deliver(db_session, application, UNFINISHED, sender="z@zephyr.example", linked=False)
    body = {"company": "Zephyr", "position": "Engineer", "finished": finished}
    added = client.post(f"/emails/{email.id}/application", json=body).json()
    shown = client.get(f"/applications/{added['application_id']}").json()
    assert (shown["status"], shown["next_action"]) == ("APPLIED", step)


def test_an_unfinished_application_does_not_take_the_status_the_ai_read(
    client: TestClient, db_session: Session, application: Application
) -> None:
    email = deliver(
        db_session,
        application,
        UNFINISHED,
        sender="z@zephyr.example",
        label=EmailClassification.INTERVIEW_INVITE,
        linked=False,
    )
    body = {"company": "Zephyr", "position": "Engineer", "finished": False}
    added = client.post(f"/emails/{email.id}/application", json=body).json()
    shown = client.get(f"/applications/{added['application_id']}").json()
    assert (shown["status"], shown["next_action"]) == ("APPLIED", "FINISH_APPLICATION")


def test_linking_from_the_inbox_can_set_and_clear_it(
    client: TestClient, db_session: Session, application: Application
) -> None:
    def step() -> str:
        return str(client.get(f"/applications/{application.id}").json()["next_action"])

    first = deliver(db_session, application, UNFINISHED, sender="x@stranger.example")
    client.post(f"/emails/{first.id}/apply", json={"finished": False})
    assert step() == "FINISH_APPLICATION"
    second = deliver(db_session, application, UNFINISHED, at=NOW + timedelta(seconds=1))
    client.post(f"/emails/{second.id}/apply", json={"finished": True})
    assert step() == "WAITING"


# --- The calendar ---


def test_without_a_deadline_it_is_on_the_calendar_today_until_done(
    client: TestClient, db_session: Session, application: Application
) -> None:
    deliver(db_session, application, UNFINISHED, at=NOW - timedelta(days=3))
    (item,) = finish_items(client)
    assert (item["id"], item["day"]) == (None, datetime.now(UTC).date().isoformat())
    assert item["application_id"] == application.id
    client.patch(f"/applications/{application.id}", json={"next_action": "WAITING"})
    assert finish_items(client) == []


def test_today_is_the_users_own_day(db_session: Session, application: Application) -> None:
    application.next_action = NextAction.FINISH_APPLICATION
    db_session.add(Preferences(user_id=application.user_id, time_zone="America/Mexico_City"))
    db_session.commit()
    late = datetime(2026, 12, 27, 3, tzinfo=UTC)  # still the 26th in Mexico
    (item,) = read_calendar(db_session, application.user_id, late).events
    assert item.day == date(2026, 12, 26)


def test_a_deadline_is_kept_and_leaves_once_it_is_finished(
    client: TestClient, db_session: Session, application: Application
) -> None:
    email = deliver(db_session, application, f"{UNFINISHED} Do it within 3 days.")
    email.links = ["https://acme.com/apply/finish"]
    db_session.commit()
    (item,) = finish_items(client)
    assert item["id"] is not None
    assert item["link"] == "https://acme.com/apply/finish"
    assert item["day"] == (NOW + timedelta(days=3)).date().isoformat()
    client.patch(f"/applications/{application.id}", json={"next_action": "WAITING"})
    assert finish_items(client) == []


def test_a_missed_deadline_still_shows_today(
    client: TestClient, db_session: Session, application: Application
) -> None:
    body = f"{UNFINISHED} Do it within 3 days."
    deliver(db_session, application, body, at=NOW - timedelta(days=10))
    days = [item["day"] for item in finish_items(client)]
    assert days[-1] == datetime.now(UTC).date().isoformat()


# --- Finding them ---


def test_the_list_can_show_only_what_needs_you(
    client: TestClient, db_session: Session, application: Application
) -> None:
    def total() -> int:
        return int(client.get("/applications", params={"needs_you": True}).json()["total"])

    application.last_activity_at = datetime.now(UTC)
    db_session.commit()
    assert total() == 0  # waiting on the company
    application.next_action = NextAction.FINISH_APPLICATION
    db_session.commit()
    assert total() == 1
    assert client.get("/applications", params={"needs_you": False}).json()["total"] == 1

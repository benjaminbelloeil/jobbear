"""The calendar, from an email arriving to what GET /calendar shows (services.calendar)."""

import json
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import settings
from app.integrations.classifier import ClassificationResult
from app.models import (
    Application,
    ApplicationStatus,
    Company,
    Email,
    EmailClassification,
    NextAction,
    User,
)
from app.models.preferences import Preferences
from app.scripts.read_email_dates import read_email_dates
from app.services.calendar import read_calendar
from app.services.email_sync import sync_emails

SECRET = "test-inbound-secret"
NOW = datetime.now(UTC).replace(microsecond=0)
# Far enough ahead to stay in the future, whenever the tests run.
SOON = (NOW + timedelta(days=10)).replace(hour=19, minute=0, second=0)
ACME = "Acme Recruiting <jobs@acme.com>"
STRANGER = "Acme Recruiting <jobs@acme-careers.example>"
INTERVIEW = EmailClassification.INTERVIEW_INVITE

Deliver = Callable[..., None]


def invite(
    start: datetime = SOON,
    *,
    uid: str = "call-1@acme.com",
    sequence: int = 0,
    method: str = "REQUEST",
    extra: str = "",
) -> str:
    end = start + timedelta(minutes=45)
    return (
        f"BEGIN:VCALENDAR\r\nVERSION:2.0\r\nMETHOD:{method}\r\nBEGIN:VEVENT\r\nUID:{uid}\r\n"
        f"SEQUENCE:{sequence}\r\nSUMMARY:Technical screen\r\n"
        f"DTSTART:{start:%Y%m%dT%H%M%SZ}\r\nDTEND:{end:%Y%m%dT%H%M%SZ}\r\n{extra}"
        "END:VEVENT\r\nEND:VCALENDAR\r\n"
    )


@pytest.fixture
def deliver(
    client: TestClient,
    db_session: Session,
    application: Application,
    auth_settings: None,  # the server's owner, who gets unaddressed email, is the test user
    monkeypatch: pytest.MonkeyPatch,
) -> Deliver:
    """Send an email in through the public intake, then sort it like the sync does."""
    monkeypatch.setattr(settings, "inbound_email_secret", SECRET)
    monkeypatch.setattr("app.api.emails.sort_soon", lambda: None)
    sent = iter(range(1000))

    def _deliver(
        text: str = "See you there.",
        *,
        invites: Any = None,
        sender: str = ACME,
        label: EmailClassification = INTERVIEW,
        subject: str = "Backend Engineer at Acme",
    ) -> None:
        payload: dict[str, Any] = {
            "message_id": f"<{next(sent)}@mail.example>",
            "sender": sender,
            "subject": subject,
            "received_at": NOW.isoformat(),
            "text": text,
        }
        if invites is not None:
            payload["invites"] = invites
        response = client.post(
            "/emails/inbound",
            content=json.dumps(payload),  # escaped like the worker does, broken characters too
            headers={"X-Inbound-Secret": SECRET, "Content-Type": "application/json"},
        )
        assert response.status_code == 201, response.text
        result = sync_emails(
            db_session,
            lambda _subject, _text: ClassificationResult(classification=label, confidence=0.97),
            threshold=0.8,
            now=NOW,
        )
        assert (result.processed, result.matched, result.errors) == (1, 1, 0)

    return _deliver


def calendar(client: TestClient) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """(what is on the calendar without the follow-ups, the questions)"""
    body = client.get("/calendar").json()
    return [e for e in body["events"] if e["kind"] != "FOLLOW_UP"], body["questions"]


def moment(value: str) -> datetime:
    return datetime.fromisoformat(value)


# --- Invites ---


def test_an_invite_is_on_the_calendar_with_its_call(client: TestClient, deliver: Deliver) -> None:
    deliver(invites=[invite(extra="LOCATION:https://meet.google.com/abc-defg-hij\r\n")])
    ((event,), questions) = calendar(client)
    assert questions == []
    assert (event["kind"], event["title"], event["company"]) == (
        "INTERVIEW",
        "Technical screen",
        "Acme",
    )
    assert moment(event["starts_at"]) == SOON
    assert moment(event["ends_at"]) == SOON + timedelta(minutes=45)
    assert event["link"] == "https://meet.google.com/abc-defg-hij"


def test_the_call_survives_an_email_full_of_links(client: TestClient, deliver: Deliver) -> None:
    deliver(
        " ".join(f"https://acme.com/page/{number}" for number in range(100)),
        invites=[invite(extra="LOCATION:https://meet.google.com/abc-defg-hij\r\n")],
    )
    assert calendar(client)[0][0]["link"] == "https://meet.google.com/abc-defg-hij"


def test_the_same_invite_twice_is_one_event(client: TestClient, deliver: Deliver) -> None:
    deliver(invites=[invite(), invite()])  # Google: inline and attached
    deliver(invites=[invite()])
    assert len(calendar(client)[0]) == 1


def test_a_reschedule_moves_the_event(client: TestClient, deliver: Deliver) -> None:
    later = SOON + timedelta(days=2)
    deliver(invites=[invite()])
    deliver(invites=[invite(later, sequence=1)])
    ((event,), questions) = calendar(client)
    assert (moment(event["starts_at"]), questions) == (later, [])
    deliver(invites=[invite(SOON, sequence=0)])  # an old copy arriving late
    assert moment(calendar(client)[0][0]["starts_at"]) == later


def test_a_cancellation_removes_it_and_a_new_invite_brings_it_back(
    client: TestClient, deliver: Deliver
) -> None:
    deliver(invites=[invite()])
    deliver(invites=[invite(sequence=1, method="CANCEL")], label=EmailClassification.OTHER)
    assert calendar(client) == ([], [])
    deliver(invites=[invite(sequence=2)])
    assert len(calendar(client)[0]) == 1


def test_a_strangers_invite_is_a_question_without_a_link(
    client: TestClient, deliver: Deliver
) -> None:
    deliver(
        invites=[invite(extra="URL:https://zoom.us/j/1\r\n")],
        sender=STRANGER,
    )
    (events, (question,)) = calendar(client)
    assert events == []
    assert (question["doubt"], question["sender"]) == ("UNKNOWN_SENDER", STRANGER)
    assert "link" not in question


@pytest.mark.parametrize("method", ["CANCEL", "REQUEST"])
def test_a_stranger_can_only_propose_a_change(
    client: TestClient, deliver: Deliver, method: str
) -> None:
    later = SOON + timedelta(days=2)
    deliver(invites=[invite()])
    for sequence in (5, 6):  # a flood stays one question
        deliver(invites=[invite(later, sequence=sequence, method=method)], sender=STRANGER)
    ((event,), (question,)) = calendar(client)
    assert moment(event["starts_at"]) == SOON
    assert question["cancels"] is (method == "CANCEL")
    assert moment(question["current"]["starts_at"]) == SOON

    assert client.post(f"/calendar/{question['id']}/confirm", json={}).status_code == 204
    events, questions = calendar(client)
    assert questions == []
    if method == "CANCEL":
        assert events == []
    else:
        assert [moment(e["starts_at"]) for e in events] == [later]


def test_turning_a_strangers_change_down_keeps_the_event(
    client: TestClient, deliver: Deliver
) -> None:
    deliver(invites=[invite()])
    deliver(invites=[invite(method="CANCEL", sequence=1)], sender=STRANGER)
    question = calendar(client)[1][0]
    assert client.post(f"/calendar/{question['id']}/dismiss").status_code == 204
    events, questions = calendar(client)
    assert (len(events), questions) == (1, [])


def test_an_invite_id_only_reaches_its_own_account(
    client: TestClient, deliver: Deliver, db_session: Session, other_user: User
) -> None:
    company = Company(name="Acme", domain="acme.com", user_id=other_user.id)
    theirs = Application(
        user_id=other_user.id, company=company, position="Engineer", applied_at=date(2026, 10, 1)
    )
    db_session.add(theirs)
    db_session.flush()
    deliver(invites=[invite()])
    db_session.add(
        Email(
            user_id=other_user.id,
            application=theirs,
            message_id="<theirs@mail.example>",
            sender=ACME,
            subject="Cancelled",
            received_at=NOW,
            classification=EmailClassification.OTHER,
            invites=[
                {
                    "uid": "call-1@acme.com",
                    "cancelled": True,
                    "sequence": 9,
                    "day": SOON.date().isoformat(),
                }
            ],
        )
    )
    db_session.commit()
    read_email_dates(db_session)
    assert len(calendar(client)[0]) == 1
    assert client.get("/calendar").json()["questions"] == []


@pytest.mark.parametrize(
    "files",
    [
        ["garbage"],
        ["x" * 200_000],
        [None, 5, {"a": 1}],
        "BEGIN:VCALENDAR",
        {"file": 1},
        ["BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:\ud800\x00\r\nEND:VEVENT\r\nEND:VCALENDAR"],
    ],
)
def test_a_broken_invite_never_loses_the_email(
    client: TestClient, deliver: Deliver, files: Any
) -> None:
    deliver(f"Your interview is on {SOON:%B} {SOON.day}, {SOON.year} at 19:00 UTC.", invites=files)
    # The email is stored and sorted, and its text still gives the date.
    assert moment(calendar(client)[0][0]["starts_at"]) == SOON


# --- Text ---


def test_an_interview_time_in_the_text(client: TestClient, deliver: Deliver) -> None:
    deliver(f"Your interview is on {SOON:%B} {SOON.day}, {SOON.year} at 7:00 PM UTC.")
    ((event,), questions) = calendar(client)
    assert (moment(event["starts_at"]), event["title"], questions) == (SOON, None, [])


def test_a_test_deadline_counts_from_the_email(client: TestClient, deliver: Deliver) -> None:
    deliver(
        "Complete it within 7 days: https://www.hackerrank.com/test/abc",
        label=EmailClassification.OA_INVITE,
    )
    ((event,), _) = calendar(client)
    assert event["kind"] == "ASSESSMENT"
    assert moment(event["starts_at"]) == NOW + timedelta(days=7)
    assert event["link"] == "https://www.hackerrank.com/test/abc"


def test_an_email_about_nothing_to_attend_adds_nothing(
    client: TestClient, deliver: Deliver
) -> None:
    text = f"The interview round ends on {SOON:%B} {SOON.day} at 7 PM UTC."
    deliver(text, label=EmailClassification.REJECTION)
    assert calendar(client) == ([], [])


def test_an_invite_replaces_what_the_text_said_earlier(
    client: TestClient, deliver: Deliver
) -> None:
    text = f"Your interview is on {SOON:%B} {SOON.day}, {SOON.year} at 7:00 PM."
    deliver(text)
    assert len(calendar(client)[1]) == 1
    deliver(invites=[invite()])
    deliver("Reminder. " + text)
    events, questions = calendar(client)
    assert ([e["title"] for e in events], questions) == (["Technical screen"], [])


def test_a_strangers_invite_never_removes_what_the_text_said(
    client: TestClient, deliver: Deliver
) -> None:
    deliver(f"Your interview is on {SOON:%B %d, %Y} at 7:00 PM UTC.")
    ((before,), _) = calendar(client)
    deliver(
        invites=[invite(SOON + timedelta(hours=1), uid="made-up@evil.example")], sender=STRANGER
    )
    (events, (question,)) = calendar(client)
    assert events == [before]
    assert question["doubt"] == "UNKNOWN_SENDER"


def test_a_time_without_a_zone_needs_the_exact_moment(client: TestClient, deliver: Deliver) -> None:
    deliver(f"Your interview is on {SOON:%B} {SOON.day}, {SOON.year} at 2:00 PM.")
    (events, (question,)) = calendar(client)
    assert events == []
    assert (question["doubt"], question["local_time"]) == ("NO_TIME_ZONE", "14:00:00")
    assert "2:00 PM" in question["quote"]

    url = f"/calendar/{question['id']}/confirm"
    assert client.post(url, json={}).status_code == 422
    naive = {"starts_at": "2027-01-05T14:00:00"}
    assert client.post(url, json=naive).status_code == 422
    exact = {"day": SOON.date().isoformat(), "starts_at": f"{SOON.date()}T14:00:00-05:00"}
    assert client.post(url, json=exact).status_code == 204
    ((event,), questions) = calendar(client)
    assert (moment(event["starts_at"]), questions) == (SOON, [])


def test_picking_one_offered_time_drops_the_others(client: TestClient, deliver: Deliver) -> None:
    second = SOON + timedelta(days=1)
    deliver(
        "Which time works for an interview?\n"
        f"- {SOON:%B} {SOON.day}, {SOON.year} at 7 PM UTC\n"
        f"- {second:%B} {second.day}, {second.year} at 7 PM UTC\n"
    )
    _, questions = calendar(client)
    assert [q["doubt"] for q in questions] == ["SEVERAL", "SEVERAL"]
    client.post(f"/calendar/{questions[1]['id']}/confirm", json={})
    events, questions = calendar(client)
    assert ([moment(e["starts_at"]) for e in events], questions) == ([second], [])


def test_a_dismissed_event_stays_away(client: TestClient, deliver: Deliver) -> None:
    deliver(invites=[invite()])
    event = calendar(client)[0][0]
    assert client.post(f"/calendar/{event['id']}/dismiss").status_code == 204
    deliver(invites=[invite(SOON + timedelta(days=1), sequence=1)])
    assert calendar(client) == ([], [])


# --- The Inbox, applications and follow-ups ---


def test_linking_an_email_in_the_inbox_reads_its_dates(
    client: TestClient, db_session: Session, application: Application
) -> None:
    email = Email(
        user_id=application.user_id,
        message_id="<unmatched@mail.example>",
        sender="Dana <dana@agency.example>",
        subject="Chat?",
        body_text=f"Can we talk on {SOON:%B} {SOON.day}, {SOON.year} at 7 PM UTC?",
        received_at=NOW,
        classification=EmailClassification.OTHER,
        confidence=0.5,
        processed_at=NOW,
    )
    db_session.add(email)
    db_session.commit()
    assert calendar(client) == ([], [])
    body = {"application_id": application.id, "to_status": "INTERVIEWING"}
    assert client.post(f"/emails/{email.id}/apply", json=body).status_code == 200
    _, (question,) = calendar(client)
    assert (question["kind"], question["doubt"]) == ("INTERVIEW", "UNKNOWN_SENDER")


def test_a_rejection_clears_what_was_still_to_come(
    client: TestClient, deliver: Deliver, application: Application, db_session: Session
) -> None:
    deliver(invites=[invite()])
    application.status = ApplicationStatus.REJECTED
    db_session.commit()
    assert calendar(client) == ([], [])


def test_follow_ups_use_the_users_own_setting_and_go_with_activity(
    client: TestClient, application: Application, db_session: Session
) -> None:
    def days() -> list[str]:
        events = client.get("/calendar").json()["events"]
        assert all(e["kind"] == "FOLLOW_UP" and e["id"] is None for e in events)
        return [e["day"] for e in events]

    assert days() == ["2026-10-08"]  # applied on October 1, 7 days by default
    client.patch("/preferences", json={"follow_up_after_days": 10})
    assert days() == ["2026-10-11"]
    application.last_activity_at = datetime(2026, 10, 5, 12, 0, tzinfo=UTC)
    db_session.commit()
    assert days() == ["2026-10-15"]
    application.next_action = NextAction.NONE
    db_session.commit()
    assert days() == []


def test_a_sent_follow_up_starts_the_wait_again(
    client: TestClient, application: Application, db_session: Session
) -> None:
    def days() -> list[str]:
        return [event["day"] for event in client.get("/calendar").json()["events"]]

    application.next_action = NextAction.FOLLOW_UP
    before = application.last_activity_at
    db_session.commit()
    saved = client.post(f"/applications/{application.id}/followed-up")
    assert saved.status_code == 200
    sent = moment(saved.json()["followed_up_at"])
    assert abs(datetime.now(UTC) - sent) < timedelta(minutes=1)
    assert saved.json()["next_action"] == "WAITING"
    assert days() == [(sent.date() + timedelta(days=7)).isoformat()]
    # Your own email is not news from the company, so it is still as quiet as it was.
    assert application.last_activity_at == before
    assert len(client.get(f"/applications/{application.id}/events").json()) == 0

    # A later answer counts from the answer.
    application.last_activity_at = sent + timedelta(days=3)
    db_session.commit()
    assert days() == [(sent.date() + timedelta(days=10)).isoformat()]


def test_an_evening_follow_up_counts_from_the_users_own_day(
    client: TestClient, application: Application, db_session: Session, user: User
) -> None:
    db_session.add(Preferences(user_id=user.id, time_zone="America/Los_Angeles"))
    # 8:30 PM on December 29 in Los Angeles.
    application.followed_up_at = datetime(2026, 12, 30, 4, 30, tzinfo=UTC)
    db_session.commit()
    events = client.get("/calendar").json()["events"]
    assert [event["day"] for event in events] == ["2027-01-05"]


def test_a_due_follow_up_needs_you_until_you_send_it(
    client: TestClient, application: Application, db_session: Session
) -> None:
    def needs_you() -> int:
        return int(client.get("/applications", params={"needs_you": True}).json()["total"])

    now = datetime.now(UTC)
    # Waiting on the company, which is where every application starts.
    assert application.next_action == NextAction.WAITING
    application.last_activity_at = now - timedelta(days=6)
    db_session.commit()
    assert needs_you() == 0
    application.last_activity_at = now - timedelta(days=7)
    db_session.commit()
    assert needs_you() == 1

    client.patch("/preferences", json={"follow_up_after_days": 10})
    assert needs_you() == 0
    client.patch("/preferences", json={"follow_up_after_days": 5})
    assert needs_you() == 1
    client.post(f"/applications/{application.id}/followed-up")
    assert needs_you() == 0
    # Still no answer: time for the next one.
    application.followed_up_at = now - timedelta(days=5)
    db_session.commit()
    assert needs_you() == 1


def test_your_own_steps_come_before_due_follow_ups_on_a_full_page(
    client: TestClient, application: Application, db_session: Session
) -> None:
    now = datetime.now(UTC)
    application.next_action = NextAction.PREPARE_OA
    application.last_activity_at = now - timedelta(days=30)
    due = Application(
        user_id=application.user_id,
        company_id=application.company_id,
        position="Newer, but only a nudge",
        applied_at=application.applied_at,
        next_action=NextAction.WAITING,
        last_activity_at=now - timedelta(days=8),
    )
    db_session.add(due)
    db_session.commit()

    page = client.get(
        "/applications", params={"needs_you": True, "sort": "own_steps", "page_size": 1}
    ).json()
    assert page["total"] == 2
    assert [item["id"] for item in page["items"]] == [application.id]


def test_a_follow_up_leaves_other_steps_alone(
    client: TestClient, application: Application, db_session: Session
) -> None:
    application.next_action = NextAction.PREPARE_INTERVIEW
    db_session.commit()
    saved = client.post(f"/applications/{application.id}/followed-up").json()
    assert saved["next_action"] == "PREPARE_INTERVIEW"


def test_only_your_own_follow_ups(
    client: TestClient, application: Application, db_session: Session, other_user: User
) -> None:
    application.user_id = other_user.id
    db_session.commit()
    assert client.post(f"/applications/{application.id}/followed-up").status_code == 404


def test_old_questions_about_past_days_are_not_asked(
    client: TestClient, deliver: Deliver, db_session: Session, user: User
) -> None:
    deliver(f"Your interview is on {SOON:%B} {SOON.day}, {SOON.year} at 2:00 PM.")
    assert len(read_calendar(db_session, user.id, NOW).questions) == 1
    assert read_calendar(db_session, user.id, NOW + timedelta(days=40)).questions == []


def test_stored_emails_can_be_read_later_and_only_once(
    client: TestClient, db_session: Session, application: Application
) -> None:
    db_session.add(
        Email(
            user_id=application.user_id,
            application=application,
            message_id="<old@mail.example>",
            sender=ACME,
            subject="Interview",
            body_text=f"Your interview is on {SOON:%B} {SOON.day}, {SOON.year} at 7 PM UTC.",
            received_at=NOW,
            classification=INTERVIEW,
        )
    )
    db_session.commit()
    assert read_email_dates(db_session) == 1
    assert read_email_dates(db_session) == 0
    assert len(calendar(client)[0]) == 1


def test_the_export_has_the_calendar(client: TestClient, deliver: Deliver) -> None:
    deliver(invites=[invite()])
    (event,) = client.get("/account/export").json()["calendar_events"]
    assert event["title"] == "Technical screen"


# --- A different time for the same day, written as text ---


def text_at(moment: datetime) -> str:
    return f"Your interview is on {moment:%B} {moment.day}, {moment:%Y} at {moment:%H:%M} UTC."


def test_a_new_time_in_the_text_asks_before_it_moves_the_event(
    client: TestClient, deliver: Deliver
) -> None:
    later = SOON + timedelta(hours=2)
    deliver(invites=[invite(extra="LOCATION:https://meet.google.com/abc-defg-hij\r\n")])
    deliver(text_at(later))
    ((event,), (question,)) = calendar(client)
    assert moment(event["starts_at"]) == SOON  # nothing moves by itself
    assert (question["doubt"], moment(question["starts_at"])) == ("DIFFERENT_TIME", later)
    assert moment(question["current"]["starts_at"]) == SOON

    assert client.post(f"/calendar/{question['id']}/confirm", json={}).status_code == 204
    ((event,), questions) = calendar(client)
    assert (moment(event["starts_at"]), questions) == (later, [])
    # The text named neither: what the invite said about the call still holds.
    assert event["title"] == "Technical screen"
    assert event["link"] == "https://meet.google.com/abc-defg-hij"


def test_a_reminder_with_the_same_time_asks_nothing(client: TestClient, deliver: Deliver) -> None:
    deliver(invites=[invite()])
    deliver(text_at(SOON))
    ((_event,), questions) = calendar(client)
    assert questions == []


def test_a_strangers_new_time_says_it_is_a_stranger(client: TestClient, deliver: Deliver) -> None:
    deliver(invites=[invite()])
    deliver(text_at(SOON + timedelta(hours=2)), sender=STRANGER)
    ((event,), (question,)) = calendar(client)
    assert moment(event["starts_at"]) == SOON
    assert question["doubt"] == "UNKNOWN_SENDER"


# --- Undoing the change an email made (services.status_undo) ---


def undo_last_change(client: TestClient, application: Application) -> None:
    events = client.get(f"/applications/{application.id}/events").json()
    last = max(event["id"] for event in events)
    response = client.post(f"/applications/{application.id}/events/{last}/undo")
    assert response.status_code == 200, response.text


def test_undoing_an_interview_turns_its_date_into_a_question(
    client: TestClient, deliver: Deliver, application: Application
) -> None:
    deliver(invites=[invite()])
    (event,), _ = calendar(client)

    undo_last_change(client, application)

    events, (question,) = calendar(client)
    assert events == []
    assert (question["id"], question["doubt"]) == (event["id"], "UNDONE")

    # The date was right after all, at another time: it goes back where the user says.
    later = SOON + timedelta(days=1)
    client.post(f"/calendar/{event['id']}/confirm", json={"starts_at": later.isoformat()})
    (event,), questions = calendar(client)
    assert moment(event["starts_at"]) == later
    assert questions == []


def test_undoing_leaves_dates_from_other_emails_alone(
    client: TestClient, deliver: Deliver, application: Application
) -> None:
    deliver(invites=[invite()])
    deliver(invites=[invite(SOON + timedelta(days=3), uid="call-2@acme.com")])

    undo_last_change(client, application)

    (event,), (question,) = calendar(client)
    assert moment(event["starts_at"]) == SOON
    assert moment(question["starts_at"]) == SOON + timedelta(days=3)


def test_undoing_a_rejection_shows_what_was_still_to_come(
    client: TestClient, deliver: Deliver, application: Application
) -> None:
    deliver(invites=[invite()])
    # Read as a rejection, but it carries an invite: that date is no reason to doubt.
    deliver(
        invites=[invite(SOON + timedelta(days=3), uid="call-2@acme.com")],
        label=EmailClassification.REJECTION,
    )
    assert calendar(client) == ([], [])

    undo_last_change(client, application)

    events, questions = calendar(client)
    assert (len(events), questions) == (2, [])

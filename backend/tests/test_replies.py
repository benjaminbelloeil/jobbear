"""Which emails sent from JobBear were answered, and where a reply is filed."""

from datetime import UTC, datetime, timedelta
from itertools import count

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.integrations.classifier import ClassificationResult
from app.models import Application, Company, Email, EmailClassification, SendState, SentEmail, User
from app.services.email_sync import process_email

SENT_AT = datetime(2026, 12, 10, 9, 30, 40, tzinfo=UTC)
SUBJECT = "Following up: Backend Engineer application"
_numbers = count(1)


@pytest.fixture
def application(db_session: Session, user: User) -> Application:
    return add_application(db_session, user, "Nimbus")


def add_application(db: Session, user: User, name: str) -> Application:
    row = Application(
        user_id=user.id,
        company=Company(user_id=user.id, name=name),
        position="Backend Engineer",
        applied_at=SENT_AT.date() - timedelta(days=20),
    )
    db.add(row)
    db.commit()
    return row


def add_sent(
    db: Session, application: Application, to: str = "ana@nimbus.example", **changes: object
) -> SentEmail:
    values: dict[str, object] = {
        "user_id": application.user_id,
        "application_id": application.id,
        "request_key": f"key-{next(_numbers)}",
        "fingerprint": "x",
        "to_address": to,
        "subject": SUBJECT,
        "state": SendState.SENT,
        "created_at": SENT_AT,
    }
    row = SentEmail(**values | changes)
    db.add(row)
    db.commit()
    return row


def add_email(db: Session, user: User, sender: str, subject: str, **changes: object) -> Email:
    values: dict[str, object] = {
        "user_id": user.id,
        "message_id": f"<reply-{next(_numbers)}@mail.example>",
        "sender": sender,
        "subject": subject,
        "received_at": SENT_AT + timedelta(days=1),
    }
    row = Email(**values | changes)
    db.add(row)
    db.commit()
    return row


def replies(client: TestClient) -> list[int | None]:
    return [row["reply"] and row["reply"]["email_id"] for row in client.get("/sent-emails").json()]


def test_an_email_waits_until_its_first_reply(
    client: TestClient, db_session: Session, user: User, application: Application
) -> None:
    add_sent(db_session, application)
    [waiting] = client.get("/sent-emails").json()
    assert (waiting["company"], waiting["to"]) == ("Nimbus", "ana@nimbus.example")
    assert waiting["sure"] is True
    assert waiting["reply"] is None

    first = add_email(db_session, user, "Ana <ana@nimbus.example>", "Your application")
    add_email(
        db_session, user, "ana@nimbus.example", "More", received_at=SENT_AT + timedelta(days=3)
    )
    [answered] = client.get("/sent-emails").json()
    assert answered["reply"]["email_id"] == first.id
    assert answered["reply"]["sender"] == "Ana <ana@nimbus.example>"


@pytest.mark.parametrize(
    ("sender", "subject", "linked"),
    [
        ("Leo <leo@elsewhere.example>", f"RE: {SUBJECT}", False),  # a colleague, by the subject
        ("Leo <leo@elsewhere.example>", f"Aw: Re: {SUBJECT.upper()}", False),
        ("Leo <leo@hr.nimbus.example>", "A call next week?", True),  # the same company
    ],
)
def test_somebody_else_can_answer(
    client: TestClient,
    db_session: Session,
    user: User,
    application: Application,
    sender: str,
    subject: str,
    linked: bool,
) -> None:
    add_sent(db_session, application)
    reply = add_email(
        db_session, user, sender, subject, application_id=application.id if linked else None
    )
    assert replies(client) == [reply.id]


@pytest.mark.parametrize(
    ("sender", "subject", "changes"),
    [
        ("ana@nimbus.example", "Before", {"received_at": SENT_AT - timedelta(minutes=2)}),
        ("ana@nimbus.example", f"Automatic reply: {SUBJECT}", {}),
        ("ana@nimbus.example", f"Respuesta automática: {SUBJECT}", {}),
        ("mailer-daemon@nimbus.example", f"Undeliverable: {SUBJECT}", {}),
        ("no-reply@nimbus.example", "We got your application", {"linked": True}),
        ("leo@nimbus.example", "Newsletter", {}),  # not about this application
        ("someone@elsewhere.example", f"Fwd: {SUBJECT}", {}),
        ("someone@elsewhere.example", SUBJECT, {}),  # the same words, but no reply
    ],
)
def test_what_is_not_a_reply(
    client: TestClient,
    db_session: Session,
    user: User,
    application: Application,
    sender: str,
    subject: str,
    changes: dict[str, object],
) -> None:
    add_sent(db_session, application)
    if changes.pop("linked", False):
        changes = {**changes, "application_id": application.id}
    add_email(db_session, user, sender, subject, **changes)
    assert replies(client) == [None]


def test_a_free_mail_address_is_one_person(
    client: TestClient, db_session: Session, user: User, application: Application
) -> None:
    add_sent(db_session, application, "ana@gmail.com")
    add_email(db_session, user, "leo@gmail.com", "Hello", application_id=application.id)
    assert replies(client) == [None]


def test_a_reply_in_the_same_minute_counts(
    client: TestClient, db_session: Session, user: User, application: Application
) -> None:
    """A forward gives the time without its seconds."""
    add_sent(db_session, application)
    reply = add_email(
        db_session, user, "ana@nimbus.example", "Hi", received_at=SENT_AT.replace(second=0)
    )
    assert replies(client) == [reply.id]


def test_only_yours_that_may_have_gone_out(
    client: TestClient,
    db_session: Session,
    user: User,
    other_user: User,
    application: Application,
) -> None:
    second = add_application(db_session, user, "Acme")
    add_sent(db_session, application, state=SendState.FAILED)
    maybe = add_sent(db_session, second, state=SendState.UNKNOWN)
    add_sent(db_session, add_application(db_session, other_user, "Theirs"))
    add_email(db_session, other_user, "ana@nimbus.example", f"Re: {SUBJECT}")

    [shown] = client.get("/sent-emails").json()
    assert (shown["id"], shown["sure"], shown["reply"]) == (maybe.id, False, None)
    assert client.get("/sent-emails", params={"application_id": application.id}).json() == []


def sort(db: Session, email: Email) -> None:
    process_email(
        db,
        email,
        lambda subject, text: ClassificationResult(
            classification=EmailClassification.OTHER, confidence=0.95
        ),
        threshold=0.8,
        now=email.received_at,
    )


def test_a_reply_is_filed_with_the_application_it_answers(
    db_session: Session, user: User, application: Application
) -> None:
    add_sent(db_session, application)
    reply = add_email(db_session, user, "leo@elsewhere.example", f"Re: {SUBJECT}")
    sort(db_session, reply)
    assert reply.application == application


def test_a_reply_that_fits_two_applications_is_not_guessed(
    db_session: Session, user: User, application: Application
) -> None:
    add_sent(db_session, application)
    add_sent(db_session, add_application(db_session, user, "Acme"))
    reply = add_email(db_session, user, "leo@elsewhere.example", f"Re: {SUBJECT}")
    sort(db_session, reply)
    assert reply.application is None


# --- Taking one off the list ---


def test_a_removed_email_is_gone_and_its_reminder_counts_from_before(
    client: TestClient, db_session: Session, application: Application
) -> None:
    earlier = add_sent(db_session, application, created_at=SENT_AT - timedelta(days=9))
    test = add_sent(db_session, application)
    application.followed_up_at = test.created_at
    db_session.commit()

    assert client.delete(f"/sent-emails/{test.id}").status_code == 204
    assert [row["id"] for row in client.get("/sent-emails").json()] == [earlier.id]
    db_session.expire_all()
    assert application.followed_up_at == earlier.created_at
    # It still counts for the daily limit, without who and what.
    assert (test.application_id, test.to_address, test.subject) == (None, "", "")

    client.delete(f"/sent-emails/{earlier.id}")
    db_session.expire_all()
    assert application.followed_up_at is None
    assert client.delete(f"/sent-emails/{earlier.id}").status_code == 404


def test_removing_an_email_keeps_a_later_follow_up(
    client: TestClient, db_session: Session, application: Application
) -> None:
    test = add_sent(db_session, application)
    later = SENT_AT + timedelta(days=2)  # "I sent it", from their own mailbox
    application.followed_up_at = later
    db_session.commit()
    client.delete(f"/sent-emails/{test.id}")
    db_session.expire_all()
    assert application.followed_up_at == later


@pytest.mark.parametrize("newest_first", [True, False])
def test_removing_every_email_goes_back_to_what_they_sent_themselves(
    client: TestClient, db_session: Session, application: Application, newest_first: bool
) -> None:
    by_hand = SENT_AT - timedelta(days=9)
    first = add_sent(db_session, application, followed_up_before=by_hand)
    second = add_sent(
        db_session,
        application,
        created_at=SENT_AT + timedelta(days=1),
        followed_up_before=first.created_at,
    )
    application.followed_up_at = second.created_at
    db_session.commit()
    for row in (second, first) if newest_first else (first, second):
        assert client.delete(f"/sent-emails/{row.id}").status_code == 204
    db_session.expire_all()
    assert application.followed_up_at == by_hand


def test_only_your_own_and_only_finished_ones_can_be_removed(
    client: TestClient, db_session: Session, application: Application, other_user: User
) -> None:
    theirs = add_sent(db_session, add_application(db_session, other_user, "Acme"))
    sending = add_sent(db_session, application, state=SendState.SENDING)
    assert client.delete(f"/sent-emails/{theirs.id}").status_code == 404
    assert client.delete(f"/sent-emails/{sending.id}").status_code == 404
    db_session.expire_all()
    assert theirs.to_address and sending.to_address

"""Sending from the user's own Gmail. Google is a fake transport; nothing leaves the machine."""

import json
import time
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta
from email import message_from_bytes
from email.message import EmailMessage
from email.policy import default
from typing import Any
from urllib.parse import parse_qs, urlsplit

import httpx
import jwt
import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from sqlalchemy import Engine, delete, event, func, select, text, update
from sqlalchemy.orm import Session

from app.api.mailbox import google_client
from app.config import settings
from app.integrations import mail_sending
from app.integrations.gmail_send import SEND_SCOPE
from app.main import app
from app.models import (
    Application,
    ApplicationStatus,
    Company,
    MailboxConnection,
    MailProvider,
    NextAction,
    Resume,
    SendState,
    SentEmail,
    User,
)
from app.schemas.mailbox import SendEmailRequest, SendFrom
from app.services import mailbox
from app.services.account import export_data

CLIENT_ID = "send-1.apps.googleusercontent.com"
KEY = "0123456789abcdef-1"


class FakeGoogle:
    def __init__(self) -> None:
        self.claims: dict[str, Any] = {}
        self.scope = f"openid email {SEND_SCOPE}"
        self.refresh: httpx.Response | None = None
        self.on_send: Callable[[], httpx.Response] = lambda: httpx.Response(200, json={"id": "1"})
        self.sent: list[EmailMessage] = []
        self.revoked: list[str] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.url.host == "gmail.googleapis.com":
            assert request.headers["authorization"] == "Bearer short-lived"
            message = message_from_bytes(request.content, policy=default)
            assert isinstance(message, EmailMessage)
            self.sent.append(message)
            return self.on_send()
        form = {k: v[0] for k, v in parse_qs(request.content.decode()).items()}
        if request.url.path == "/revoke":
            self.revoked.append(form["token"])
            return httpx.Response(200)
        if form["grant_type"] == "refresh_token":
            assert form["refresh_token"] == "lasting-key"
            return self.refresh or httpx.Response(200, json={"access_token": "short-lived"})
        id_token = jwt.encode(self.claims, "k" * 32, algorithm="HS256")
        return httpx.Response(
            200, json={"id_token": id_token, "refresh_token": "lasting-key", "scope": self.scope}
        )


@pytest.fixture
def google(auth_settings: None, monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeGoogle]:
    monkeypatch.setattr(settings, "gmail_send_client_id", CLIENT_ID)
    monkeypatch.setattr(settings, "gmail_send_client_secret", "not-a-real-secret")
    monkeypatch.setattr(settings, "mailbox_encryption_key", Fernet.generate_key().decode())
    monkeypatch.setattr(settings, "app_url", "https://app.example")
    fake = FakeGoogle()
    with httpx.Client(transport=httpx.MockTransport(fake)) as client:
        app.dependency_overrides[google_client] = lambda: client
        yield fake
        app.dependency_overrides.pop(google_client, None)


def connect(client: TestClient, google: FakeGoogle, **changes: str) -> httpx.Response:
    begun = client.post("/mailbox/connect/start").json()
    query = parse_qs(urlsplit(begun["url"]).query)
    google.claims = {
        "iss": "https://accounts.google.com",
        "aud": CLIENT_ID,
        "exp": datetime.now(UTC) + timedelta(hours=1),
        "sub": "google-1",
        "email": "Sam@gmail.example",
        "nonce": query["nonce"][0],
    }
    body = {"code": "once", "state": query["state"][0], "flow": begun["flow"], **changes}
    response: httpx.Response = client.post(  # type: ignore[assignment]
        "/mailbox/connect/finish", json=body
    )
    return response


@pytest.fixture
def application(db_session: Session, user: User) -> Application:
    """Applied a month ago without an answer, so the follow-up is due."""
    user.name = "Sam Lee"
    row = Application(
        user_id=user.id,
        company=Company(user_id=user.id, name="Nimbus", contact_email="jobs@nimbus.example"),
        position="Engineer",
        applied_at=date.today() - timedelta(days=30),
        status=ApplicationStatus.APPLIED,
    )
    db_session.add(row)
    db_session.commit()
    return row


def send(client: TestClient, application: Application, **changes: Any) -> httpx.Response:
    body = {
        "request_key": KEY,
        "to": "jobs@nimbus.example",
        "subject": "Following up: Engineer application",
        "body": "Hello,\n\n¿Any news? 🐻",
        "follow_up": True,
        "mailbox": {"provider": "gmail", "email": "sam@gmail.example"},
        **changes,
    }
    response: httpx.Response = client.post(  # type: ignore[assignment]
        f"/applications/{application.id}/send-email", json=body
    )
    return response


# --- Connecting ---


def test_off_without_its_settings(client: TestClient, application: Application) -> None:
    assert client.get("/mailbox").json() == {"providers": [], "mailboxes": []}
    assert client.post("/mailbox/connect/start").status_code == 404
    assert send(client, application).status_code == 404


def test_connects_with_permission_to_send_and_nothing_else(
    client: TestClient, google: FakeGoogle, db_session: Session, user: User
) -> None:
    url = client.post("/mailbox/connect/start").json()["url"]
    query = parse_qs(urlsplit(url).query)
    assert query["scope"] == [f"openid email {SEND_SCOPE}"]
    assert query["redirect_uri"] == ["https://app.example/auth/gmail"]

    shown = connect(client, google).json()
    row = db_session.scalars(select(MailboxConnection)).one()
    assert shown == {
        "providers": ["gmail"],
        "mailboxes": [{"id": row.id, "provider": "gmail", "email": "sam@gmail.example"}],
    }
    assert client.get("/mailbox").json() == shown

    assert b"lasting-key" not in row.refresh_token
    exported = export_data(db_session, user, datetime.now(UTC))
    assert "lasting-key" not in json.dumps(exported, default=str)


def test_a_connection_started_by_somebody_else_is_refused(
    client: TestClient, google: FakeGoogle, db_session: Session
) -> None:
    other = User(email="other@example.com")
    db_session.add(other)
    db_session.commit()
    theirs = mailbox.start(settings, other, MailProvider.GMAIL, datetime.now(UTC))
    state = parse_qs(urlsplit(theirs.url).query)["state"][0]
    refused = connect(client, google, flow=theirs.flow, state=state)
    assert (refused.status_code, refused.json()["detail"]) == (400, "expired")
    assert connect(client, google, state="another").status_code == 400


def test_says_so_when_sending_was_not_allowed(client: TestClient, google: FakeGoogle) -> None:
    google.scope = "openid email"
    refused = connect(client, google)
    assert (refused.status_code, refused.json()["detail"]) == (403, "permission")
    assert client.get("/mailbox").json()["mailboxes"] == []


def test_disconnecting_gives_the_permission_back(client: TestClient, google: FakeGoogle) -> None:
    mine = connect(client, google).json()["mailboxes"][0]["id"]
    assert client.delete(f"/mailbox/{mine}").status_code == 204
    assert google.revoked == ["lasting-key"]
    assert client.get("/mailbox").json()["mailboxes"] == []
    assert client.delete(f"/mailbox/{mine}").status_code == 204
    assert google.revoked == ["lasting-key"]


def test_connecting_the_same_mailbox_again_keeps_one(
    client: TestClient, google: FakeGoogle
) -> None:
    first = connect(client, google).json()
    assert connect(client, google).json() == first
    # Giving the old key back would take back the new permission too.
    assert google.revoked == []


def test_only_your_own_mailbox_can_be_disconnected(
    client: TestClient, google: FakeGoogle, db_session: Session
) -> None:
    other = User(email="other@example.com")
    db_session.add(other)
    db_session.flush()
    key = Fernet(settings.mailbox_encryption_key).encrypt(b"their-key")
    theirs = MailboxConnection(user_id=other.id, email="other@gmail.example", refresh_token=key)
    db_session.add(theirs)
    db_session.commit()
    assert client.delete(f"/mailbox/{theirs.id}").status_code == 204
    assert google.revoked == []
    assert db_session.scalars(select(MailboxConnection)).all() == [theirs]
    assert client.get("/mailbox").json()["mailboxes"] == []


# --- Sending ---


def test_nothing_is_sent_to_an_address_that_can_not_receive_it(
    client: TestClient,
    google: FakeGoogle,
    db_session: Session,
    application: Application,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connect(client, google)
    monkeypatch.setattr("app.services.mailbox.can_receive", lambda _address: False)
    response = send(client, application, to="jobs@nimbus.exmaple")
    assert response.status_code == 422
    assert response.json()["detail"].startswith("nimbus.exmaple doesn’t take email.")
    assert db_session.scalars(select(SentEmail)).all() == []


def test_sends_with_the_resume_and_starts_the_wait_again(
    client: TestClient,
    google: FakeGoogle,
    db_session: Session,
    application: Application,
) -> None:
    connect(client, google)
    resume = Resume(
        user_id=application.user_id, name="A", file_name="sam.pdf", size_bytes=6, data=b"%PDF-\xff"
    )
    db_session.add(resume)
    db_session.commit()
    (due,) = client.get("/follow-ups").json()
    assert due["application"]["id"] == application.id
    assert due["contact"]["address"] == "jobs@nimbus.example"

    assert send(client, application, resume_id=resume.id).json() == {"state": "SENT"}

    (message,) = google.sent
    assert message["To"] == "jobs@nimbus.example"
    assert message["From"] == "Sam Lee <sam@gmail.example>"
    assert message["Bcc"] is None
    text = message.get_body()
    assert text is not None
    assert text.get_content().replace("\r\n", "\n").strip() == "Hello,\n\n¿Any news? 🐻"
    (attached,) = message.iter_attachments()
    assert (attached.get_filename(), attached.get_content()) == ("sam.pdf", b"%PDF-\xff")
    assert client.get("/follow-ups").json() == []


def test_the_same_email_is_sent_once(
    client: TestClient, google: FakeGoogle, application: Application
) -> None:
    connect(client, google)
    for _ in range(3):
        assert send(client, application).json() == {"state": "SENT"}
    assert len(google.sent) == 1


def test_a_follow_up_that_is_no_longer_due_is_refused(
    client: TestClient, google: FakeGoogle, application: Application
) -> None:
    connect(client, google)
    send(client, application)
    again = send(client, application, request_key="another-tab-000001")
    assert (again.status_code, again.json()["detail"]) == (409, "not_due")
    assert len(google.sent) == 1
    # Written by hand on the application's page, it may go out any day.
    by_hand = {"request_key": "by-hand-0000000001", "follow_up": False}
    asked = send(client, application, **by_hand).json()["detail"]
    own = send(client, application, **by_hand, after_email=asked["email_id"])
    assert own.json() == {"state": "SENT"}


@pytest.mark.parametrize("lost", ["timeout", "server error"])
def test_when_the_answer_is_lost_it_never_tries_again(
    client: TestClient, google: FakeGoogle, application: Application, lost: str
) -> None:
    connect(client, google)

    def answer() -> httpx.Response:
        if lost == "timeout":
            raise httpx.ReadTimeout("no answer")
        return httpx.Response(503)

    google.on_send = answer
    for _ in range(2):
        answered = send(client, application).json()
        assert answered["state"] == "UNKNOWN"
    assert len(google.sent) == 1
    (row,) = client.get("/follow-ups").json()
    assert row["maybe_sent"] == answered["email_id"]


def test_a_refused_email_stays_due(
    client: TestClient, google: FakeGoogle, application: Application
) -> None:
    connect(client, google)
    google.on_send = lambda: httpx.Response(400)
    refused = send(client, application)
    assert (refused.status_code, refused.json()["detail"]) == (502, "not_sent")
    (row,) = client.get("/follow-ups").json()
    assert row["maybe_sent"] is None
    google.on_send = lambda: httpx.Response(200)
    assert send(client, application, request_key="second-try-000001").json() == {"state": "SENT"}


def test_a_permission_taken_back_asks_to_connect_again(
    client: TestClient, google: FakeGoogle, application: Application
) -> None:
    connect(client, google)
    google.refresh = httpx.Response(400, json={"error": "invalid_grant"})
    refused = send(client, application)
    assert (refused.status_code, refused.json()["detail"]) == (409, "not_connected")
    assert client.get("/mailbox").json()["mailboxes"] == []
    assert google.sent == []


def test_needs_a_mailbox(client: TestClient, google: FakeGoogle, application: Application) -> None:
    assert send(client, application).json()["detail"] == "not_connected"


def test_another_encryption_key_means_connecting_again(
    client: TestClient,
    google: FakeGoogle,
    application: Application,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connect(client, google)
    monkeypatch.setattr(settings, "mailbox_encryption_key", Fernet.generate_key().decode())
    assert send(client, application).json()["detail"] == "not_connected"


@pytest.mark.parametrize(
    "changes",
    [
        {"subject": "Hi\r\nBcc: everyone@example.com"},
        {"subject": " "},
        {"to": "jobs@nimbus.example, more@example.com"},
        {"to": "jobs@nimbus.example\nBcc: more@example.com"},
        {"body": ""},
        {"request_key": "short"},
    ],
)
def test_nobody_can_be_added_to_the_email(
    client: TestClient, google: FakeGoogle, application: Application, changes: dict[str, str]
) -> None:
    connect(client, google)
    assert send(client, application, **changes).status_code == 422
    assert google.sent == []


def test_a_page_from_before_an_update_has_to_be_reloaded(
    client: TestClient, google: FakeGoogle, application: Application
) -> None:
    connect(client, google)
    # It didn't say which mailbox the email would go out from.
    refused = send(client, application, mailbox=None)
    assert refused.status_code == 409
    assert "Reload this page" in refused.json()["detail"]
    assert google.sent == []


def test_only_your_own_applications_and_resumes(
    client: TestClient, google: FakeGoogle, db_session: Session, application: Application
) -> None:
    connect(client, google)
    other = User(email="other@example.com")
    db_session.add(other)
    db_session.flush()
    resume = Resume(user_id=other.id, name="A", file_name="x.pdf", size_bytes=1, data=b"x")
    db_session.add(resume)
    db_session.commit()
    assert send(client, application, resume_id=resume.id).status_code == 404
    application.user_id = other.id
    db_session.commit()
    assert send(client, application).status_code == 404
    assert client.get("/follow-ups").json() == []
    assert google.sent == []


def test_a_daily_limit(
    client: TestClient,
    google: FakeGoogle,
    application: Application,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(mailbox, "MAX_PER_DAY", 1)
    connect(client, google)
    send(client, application)
    again = send(client, application, request_key="one-too-many-0001", follow_up=False)
    assert again.status_code == 429
    assert len(google.sent) == 1


def test_a_send_cut_off_halfway_counts_as_maybe_sent(
    client: TestClient, google: FakeGoogle, db_session: Session, application: Application
) -> None:
    connect(client, google)
    db_session.add(
        SentEmail(
            user_id=application.user_id,
            application_id=application.id,
            request_key=KEY,
            fingerprint="",
            to_address="jobs@nimbus.example",
            subject="Hi",
            created_at=datetime.now(UTC) - timedelta(minutes=5),
        )
    )
    db_session.commit()
    assert send(client, application).json()["state"] == "UNKNOWN"
    assert google.sent == []


def test_deleting_the_account_gives_the_permission_back(
    client: TestClient, google: FakeGoogle, db_session: Session, user: User
) -> None:
    connect(client, google)
    assert (
        client.post("/account/delete", json={"confirm_email": "wrong@x.example"}).status_code == 400
    )
    assert google.revoked == []
    assert client.post("/account/delete", json={"confirm_email": user.email}).status_code == 204
    assert google.revoked == ["lasting-key"]
    assert db_session.scalars(select(MailboxConnection)).all() == []


def test_an_edited_email_is_not_called_sent_when_the_first_version_was(
    client: TestClient, google: FakeGoogle, application: Application
) -> None:
    connect(client, google)
    send(client, application)
    # The page lost the first answer, so it asks again under the same key, with a new text.
    edited = send(client, application, body="Hello, one more thing.")
    assert edited.json() == {"state": "EARLIER_SENT"}
    assert len(google.sent) == 1


def test_a_retry_that_waited_for_the_first_try_gets_its_answer(
    client: TestClient,
    google: FakeGoogle,
    db_session: Session,
    application: Application,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(mailbox, "MAX_PER_DAY", 1)
    connect(client, google)
    execute = db_session.execute
    waited = []

    def wait_for_the_lock(statement: Any, *args: Any, **kwargs: Any) -> Any:
        if "FOR UPDATE" in str(statement):
            monkeypatch.setattr(db_session, "execute", execute)
            waited.append(send(client, application).json())
        return execute(statement, *args, **kwargs)

    monkeypatch.setattr(db_session, "execute", wait_for_the_lock)
    assert send(client, application).json() == {"state": "SENT"}
    assert waited == [{"state": "SENT"}]
    assert len(google.sent) == 1


def test_deleting_the_application_does_not_give_the_daily_limit_back(
    client: TestClient,
    google: FakeGoogle,
    db_session: Session,
    application: Application,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(mailbox, "MAX_PER_DAY", 1)
    connect(client, google)
    send(client, application)
    other = Application(
        user_id=application.user_id,
        company_id=application.company_id,
        position="Other",
        applied_at=date.today(),
        status=ApplicationStatus.APPLIED,
    )
    db_session.add(other)
    db_session.commit()
    assert client.delete(f"/applications/{application.id}").status_code == 204
    again = send(client, other, request_key="after-deleting-0001", follow_up=False)
    assert again.status_code == 429
    # What counts stays; who it went to and about what goes with the application.
    row = db_session.scalars(select(SentEmail).execution_options(populate_existing=True)).one()
    assert (row.application_id, row.to_address, row.subject) == (None, "", "")


def test_connecting_again_during_a_failed_send_keeps_the_new_connection(
    client: TestClient,
    google: FakeGoogle,
    db_session: Session,
    application: Application,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connect(client, google)
    monkeypatch.setattr(db_session, "expire_on_commit", False)  # as in production

    def answer() -> httpx.Response:
        new = Fernet(settings.mailbox_encryption_key).encrypt(b"new-key")
        db_session.connection().execute(update(MailboxConnection).values(refresh_token=new))
        return httpx.Response(401)

    google.on_send = answer
    assert send(client, application).json()["detail"] == "not_connected"
    assert len(client.get("/mailbox").json()["mailboxes"]) == 1


def test_a_next_step_chosen_during_the_send_is_kept(
    client: TestClient,
    google: FakeGoogle,
    db_session: Session,
    application: Application,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connect(client, google)
    application.next_action = NextAction.FOLLOW_UP
    db_session.commit()
    monkeypatch.setattr(db_session, "expire_on_commit", False)  # as in production

    def answer() -> httpx.Response:
        db_session.connection().execute(
            update(Application).values(next_action=NextAction.PREPARE_INTERVIEW)
        )
        return httpx.Response(200)

    google.on_send = answer
    assert send(client, application).json() == {"state": "SENT"}
    db_session.refresh(application)
    assert application.next_action == NextAction.PREPARE_INTERVIEW
    assert application.followed_up_at is not None


def test_a_late_success_is_not_overwritten_by_maybe(
    client: TestClient,
    google: FakeGoogle,
    db_session: Session,
    application: Application,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connect(client, google)
    send(client, application)
    monkeypatch.setattr(db_session, "expire_on_commit", False)  # as in production
    row = db_session.scalars(select(SentEmail)).one()
    row.state = SendState.SENDING
    row.created_at = datetime.now(UTC) - timedelta(minutes=5)
    db_session.commit()
    db_session.connection().execute(update(SentEmail).values(state=SendState.SENT))
    assert mailbox._settled(db_session, row, datetime.now(UTC)).state == SendState.SENT


def test_a_late_success_leaves_the_reminder_of_a_removed_email(
    client: TestClient, db_session: Session, google: FakeGoogle, application: Application
) -> None:
    connect(client, google)

    def removed_meanwhile() -> httpx.Response:
        row = db_session.scalars(select(SentEmail)).one()
        row.state = SendState.UNKNOWN  # another try gave up waiting
        db_session.commit()
        assert mailbox.forget_sent(db_session, application.user_id, row.id)
        return httpx.Response(200, json={"id": "1"})

    google.on_send = removed_meanwhile
    send(client, application)
    db_session.expire_all()
    assert len(google.sent) == 1
    assert application.followed_up_at is None


def test_remembers_the_follow_up_before_an_email(
    client: TestClient, db_session: Session, google: FakeGoogle, application: Application
) -> None:
    connect(client, google)
    by_hand = datetime.now(UTC) - timedelta(days=20)
    application.followed_up_at = by_hand
    db_session.commit()
    send(client, application)
    db_session.expire_all()
    row = db_session.scalars(select(SentEmail)).one()
    assert (row.state, row.followed_up_before) == (SendState.SENT, by_hand)
    assert client.delete(f"/sent-emails/{row.id}").status_code == 204
    db_session.expire_all()
    assert application.followed_up_at == by_hand


@pytest.mark.parametrize(
    ("answer", "minutes", "reason"),
    [
        (SendState.UNKNOWN, 60 * 24 * 30, "maybe_sent"),
        (SendState.SENDING, 5, "maybe_sent"),  # the server stopped halfway
        (SendState.SENDING, 0, "still_sending"),
        (SendState.SENT, 60, "already_sent"),
        (SendState.SENT, 60 * 25, None),
        (SendState.FAILED, 0, None),
    ],
)
def test_asks_before_a_second_email_to_the_same_company(
    client: TestClient,
    google: FakeGoogle,
    db_session: Session,
    application: Application,
    answer: SendState,
    minutes: int,
    reason: str | None,
) -> None:
    connect(client, google)
    db_session.add(
        SentEmail(
            user_id=application.user_id,
            application_id=application.id,
            request_key="the-first-one-0001",
            fingerprint="",
            to_address="jobs@nimbus.example",
            subject="Hi",
            state=answer,
            created_at=datetime.now(UTC) - timedelta(minutes=minutes),
        )
    )
    db_session.commit()
    first = send(client, application)
    if reason is None:
        assert first.json() == {"state": "SENT"}
        return
    assert (first.status_code, first.json()["detail"]["reason"]) == (409, reason)
    assert google.sent == []
    again = send(client, application, after_email=first.json()["detail"]["email_id"])
    # Seen and confirmed again. Only one that is still going out can't be decided about yet.
    assert again.status_code == (409 if reason == "still_sending" else 200)


def test_a_try_after_maybe_does_not_ask_forever(
    client: TestClient, google: FakeGoogle, application: Application
) -> None:
    connect(client, google)
    google.on_send = lambda: httpx.Response(503)
    first = send(client, application).json()
    assert first["state"] == "UNKNOWN"
    google.on_send = lambda: httpx.Response(400)
    second = send(
        client, application, request_key="second-0000000001", after_email=first["email_id"]
    )
    assert second.json()["detail"] == "not_sent"
    # That one surely didn't go out, but the first still may have.
    third = send(client, application, request_key="third-00000000001")
    assert third.json()["detail"] == {"reason": "maybe_sent", "email_id": first["email_id"]}


def test_a_yes_covers_only_the_email_it_was_about(
    client: TestClient, google: FakeGoogle, application: Application
) -> None:
    connect(client, google)
    google.on_send = lambda: httpx.Response(503)
    seen = send(client, application).json()["email_id"]
    later = send(client, application, request_key="second-0000000001", after_email=seen).json()
    # The same yes again, from a page that never heard about the second one.
    third = send(client, application, request_key="third-00000000001", after_email=seen)
    assert third.json()["detail"] == {"reason": "maybe_sent", "email_id": later["email_id"]}
    assert len(google.sent) == 2


def test_deleting_waits_for_an_email_that_is_being_saved(
    client: TestClient,
    google: FakeGoogle,
    db_session: Session,
    application: Application,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connect(client, google)
    send(client, application)
    execute = db_session.execute
    seen: list[str] = []

    def record(statement: Any, *args: Any, **kwargs: Any) -> Any:
        seen.append(str(statement))
        return execute(statement, *args, **kwargs)

    monkeypatch.setattr(db_session, "execute", record)
    client.delete(f"/applications/{application.id}")
    locked = next(i for i, s in enumerate(seen) if "applications" in s and "FOR UPDATE" in s)
    cleared = next(i for i, s in enumerate(seen) if s.startswith("UPDATE sent_emails"))
    assert locked < cleared


def test_an_application_deleted_just_before_sending_sends_nothing(
    client: TestClient,
    google: FakeGoogle,
    db_session: Session,
    application: Application,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connect(client, google)
    build = mail_sending.build_message

    def deleted_meanwhile(**kwargs: Any) -> Any:
        db_session.connection().execute(delete(Application))
        return build(**kwargs)

    monkeypatch.setattr(mail_sending, "build_message", deleted_meanwhile)
    assert send(client, application).status_code == 404
    assert google.sent == []


# --- Part of a pass ---


@pytest.mark.parametrize("access", ["free", "paused", "trial", "pass"])
def test_sending_is_part_of_a_pass(
    client: TestClient,
    google: FakeGoogle,
    db_session: Session,
    user: User,
    application: Application,
    monkeypatch: pytest.MonkeyPatch,
    access: str,
) -> None:
    mine = connect(client, google).json()["mailboxes"][0]["id"]  # before the pass ended
    monkeypatch.setattr(settings, "billing_enabled", True)
    monkeypatch.setattr(settings, "admin_email", "owner@example.com")
    now = datetime.now(UTC)
    user.trial_ends_at = now + timedelta(days=3 if access == "trial" else -1)
    user.pass_ends_at = now + timedelta(days=9) if access in ("pass", "paused") else None
    user.paused_at = now if access == "paused" else None
    db_session.commit()

    tried = send(client, application)
    again = client.post("/mailbox/connect/start")
    # The drafts, and leaving, never need one.
    assert len(client.get("/follow-ups").json()) == (1 if access in ("free", "paused") else 0)
    if access in ("free", "paused"):
        assert (tried.status_code, again.status_code) == (402, 402)
        assert "pass" in tried.json()["detail"]
        assert google.sent == []
        body = {"code": "once", "state": "s", "flow": "f"}
        assert client.post("/mailbox/connect/finish", json=body).status_code == 402
    else:
        assert tried.json() == {"state": "SENT"}
        assert again.status_code == 200
    assert client.delete(f"/mailbox/{mine}").status_code == 204


def test_what_happened_can_still_be_read_after_the_pass_ended(
    client: TestClient,
    google: FakeGoogle,
    db_session: Session,
    user: User,
    application: Application,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connect(client, google)
    assert send(client, application).json() == {"state": "SENT"}  # the page never heard this
    monkeypatch.setattr(settings, "billing_enabled", True)
    monkeypatch.setattr(settings, "admin_email", "owner@example.com")
    user.trial_ends_at = datetime.now(UTC) - timedelta(days=1)
    db_session.commit()

    assert send(client, application).json() == {"state": "SENT"}
    assert send(client, application, request_key="another-key-entirely").status_code == 402
    assert len(google.sent) == 1


# --- Deleting and sending at the same moment, on two real connections ---


@pytest.fixture
def committed(engine: Engine, google: FakeGoogle) -> Iterator[int]:
    """An application that other connections see too. Returns its id."""
    with Session(engine, expire_on_commit=False) as db:
        user = User(email="two-connections@x.example")
        db.add(user)
        db.flush()
        application = Application(
            user_id=user.id,
            company=Company(user_id=user.id, name="Nimbus"),
            position="Engineer",
            applied_at=date.today(),
        )
        locked = Fernet(settings.mailbox_encryption_key).encrypt(b"lasting-key")
        db.add_all(
            [
                application,
                MailboxConnection(user_id=user.id, email="sam@gmail.example", refresh_token=locked),
            ]
        )
        db.commit()
        yield application.id
        db.execute(delete(User).where(User.id == user.id))
        db.commit()


def one_waits(engine: Engine) -> None:
    """Until one connection to the test database is waiting for another."""
    waiting = text(
        "SELECT count(*) FROM pg_stat_activity "
        "WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0"
    )
    for _ in range(200):
        with engine.connect() as connection:
            if connection.scalar(waiting):
                return
        time.sleep(0.02)
    raise AssertionError("Neither waited for the other.")


def session(engine: Engine) -> Session:
    db = Session(engine, expire_on_commit=False)
    db.execute(text("SET lock_timeout = '10s'"))  # a deadlock fails instead of hanging
    return db


def send_for_real(engine: Engine, google: FakeGoogle, application_id: int, pause: Any) -> str:
    request = SendEmailRequest(
        request_key=KEY,
        to="jobs@nimbus.example",
        subject="Hi",
        body="Any news?",
        mailbox=SendFrom(provider=MailProvider.GMAIL, email="sam@gmail.example"),
    )
    with (
        session(engine) as db,
        httpx.Client(transport=httpx.MockTransport(google)) as http,
    ):
        application = db.get_one(Application, application_id)
        user = db.get_one(User, application.user_id)
        if pause:
            event.listen(db, "before_commit", pause, once=True)
        now = datetime.now(UTC)
        return mailbox.send(db, settings, user, application, request, now, http).state


def delete_for_real(engine: Engine, application_id: int, pause: Callable[[], None] | None) -> None:
    with session(engine) as db:
        application = db.get_one(Application, application_id)
        mailbox.forget_application(db, application_id)
        if pause:
            pause()
        db.delete(application)
        db.commit()


def test_a_send_that_meets_a_deletion_sends_nothing(
    engine: Engine, google: FakeGoogle, committed: int
) -> None:
    with ThreadPoolExecutor(1) as other:
        sending: list[Any] = []

        def send_meanwhile() -> None:
            sending.append(other.submit(send_for_real, engine, google, committed, None))
            one_waits(engine)

        delete_for_real(engine, committed, send_meanwhile)
        with pytest.raises(mailbox.ApplicationGoneError):
            sending[0].result(timeout=20)
    assert google.sent == []


def test_a_deletion_that_meets_a_send_clears_that_email_too(
    engine: Engine, google: FakeGoogle, committed: int
) -> None:
    with ThreadPoolExecutor(1) as other:
        deleting: list[Any] = []

        def delete_meanwhile(db: Session) -> None:
            db.flush()  # the email is written, but not committed yet
            deleting.append(other.submit(delete_for_real, engine, committed, None))
            one_waits(engine)

        assert send_for_real(engine, google, committed, delete_meanwhile) == SendState.SENT
        deleting[0].result(timeout=20)
    with Session(engine) as db:
        left = db.execute(
            select(SentEmail.application_id, SentEmail.to_address, SentEmail.subject)
            .join(User, User.id == SentEmail.user_id)
            .where(User.email == "two-connections@x.example")
        ).one()
        assert tuple(left) == (None, "", "")
        assert db.scalar(select(func.count()).where(Application.id == committed)) == 0

"""Sending from Outlook, iCloud and Yahoo. Microsoft is a fake transport and the mail servers are
a fake smtplib, so nothing leaves the machine. What all providers share is in test_mailbox.py."""

import base64
import json
import smtplib
from collections.abc import Callable, Iterator
from datetime import UTC, date, datetime, timedelta
from email import message_from_bytes
from email.policy import default
from typing import Any
from urllib.parse import parse_qs, urlsplit

import httpx
import jwt
import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api import mailbox as mailbox_api
from app.api.mailbox import google_client
from app.config import Settings, settings
from app.integrations import smtp_send
from app.main import app
from app.models import (
    Application,
    ApplicationStatus,
    Company,
    MailboxConnection,
    MailProvider,
    Resume,
    User,
)
from app.services.production_checks import production_problems
from app.services.rate_limit import RateLimiter

CLIENT_ID = "outlook-app-1"
TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad"
APP_PASSWORD = "abcd-efgh-ijkl-mnop"


class FakeMicrosoft:
    def __init__(self) -> None:
        self.claims: dict[str, Any] = {}
        self.scope = "openid email profile https://graph.microsoft.com/Mail.Send"
        self.keys: list[str] = []
        self.refresh: httpx.Response | None = None
        self.on_send: Callable[[], httpx.Response] = lambda: httpx.Response(202)
        self.sent: list[dict[str, Any]] = []
        self.revoked: list[str] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.url.host == "graph.microsoft.com":
            assert request.url.path == "/v1.0/me/sendMail"
            assert request.headers["authorization"] == "Bearer short-lived"
            self.sent.append(json.loads(request.content)["message"])
            return self.on_send()
        form = {k: v[0] for k, v in parse_qs(request.content.decode()).items()}
        if request.url.host == "oauth2.googleapis.com":
            self.revoked.append(form["token"])
            return httpx.Response(200)
        assert request.url.host == "login.microsoftonline.com"
        if form["grant_type"] == "refresh_token":
            self.keys.append(form["refresh_token"])
            return self.refresh or httpx.Response(
                200,
                json={"access_token": "short-lived", "refresh_token": f"key-{len(self.keys) + 1}"},
            )
        return httpx.Response(
            200,
            json={
                "id_token": jwt.encode(self.claims, "k" * 32, algorithm="HS256"),
                "refresh_token": "key-1",
                "scope": self.scope,
            },
        )


class FakeServer:
    """What smtp_send uses of smtplib.SMTP."""

    def __init__(self) -> None:
        self.password = APP_PASSWORD
        self.sent: list[tuple[str, list[str], bytes]] = []
        self.answer: Callable[[], dict[str, Any]] = lambda: {}

    def login(self, email: str, password: str) -> None:
        if password != self.password:
            raise smtplib.SMTPAuthenticationError(535, b"no")

    def sendmail(self, sender: str, to: list[str], message: bytes) -> dict[str, Any]:
        self.sent.append((sender, to, message))
        return self.answer()

    def close(self) -> None:
        pass


@pytest.fixture(autouse=True)
def turned_on(auth_settings: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "outlook_send_client_id", CLIENT_ID)
    monkeypatch.setattr(settings, "outlook_send_client_secret", "not-a-real-secret")
    monkeypatch.setattr(settings, "smtp_sending_enabled", True)
    monkeypatch.setattr(settings, "mailbox_encryption_key", Fernet.generate_key().decode())
    monkeypatch.setattr(settings, "app_url", "https://app.example")
    monkeypatch.setattr(mailbox_api, "_password_tries", RateLimiter(timedelta(hours=1)))


@pytest.fixture
def microsoft() -> Iterator[FakeMicrosoft]:
    fake = FakeMicrosoft()
    with httpx.Client(transport=httpx.MockTransport(fake)) as client:
        app.dependency_overrides[google_client] = lambda: client
        yield fake
        app.dependency_overrides.pop(google_client, None)


@pytest.fixture
def server(monkeypatch: pytest.MonkeyPatch) -> FakeServer:
    fake = FakeServer()
    monkeypatch.setattr(smtp_send, "_open", lambda provider: fake)
    return fake


@pytest.fixture
def application(db_session: Session, user: User) -> Application:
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


def connect_outlook(client: TestClient, microsoft: FakeMicrosoft, **claims: Any) -> httpx.Response:
    begun = client.post("/mailbox/connect/start", json={"provider": "outlook"}).json()
    query = parse_qs(urlsplit(begun["url"]).query)
    microsoft.claims = {
        "iss": f"https://login.microsoftonline.com/{TENANT}/v2.0",
        "tid": TENANT,
        "aud": CLIENT_ID,
        "exp": datetime.now(UTC) + timedelta(hours=1),
        "preferred_username": "Sam@outlook.example",
        "nonce": query["nonce"][0],
        **claims,
    }
    response: httpx.Response = client.post(  # type: ignore[assignment]
        "/mailbox/connect/finish",
        json={"code": "once", "state": query["state"][0], "flow": begun["flow"]},
    )
    return response


def connect_password(client: TestClient, **changes: str) -> httpx.Response:
    body = {"provider": "icloud", "email": "sam@icloud.com", "password": APP_PASSWORD, **changes}
    response: httpx.Response = client.post(  # type: ignore[assignment]
        "/mailbox/connect/password", json=body
    )
    return response


def send(client: TestClient, application: Application, **changes: Any) -> httpx.Response:
    """Confirmed for the first mailbox that is connected, unless the test names another."""
    now = client.get("/mailbox").json()["mailboxes"]
    body = {
        "mailbox": now[0] if now else {"provider": "outlook", "email": "sam@outlook.example"},
        "request_key": "0123456789abcdef-1",
        "to": "jobs@nimbus.example",
        "subject": "Following up",
        "body": "Hello,\n\n¿Any news? 🐻",
        **changes,
    }
    response: httpx.Response = client.post(  # type: ignore[assignment]
        f"/applications/{application.id}/send-email", json=body
    )
    return response


def resume(db: Session, application: Application, data: bytes = b"%PDF-\xff") -> int:
    row = Resume(
        user_id=application.user_id,
        name="A",
        file_name="sam.pdf",
        size_bytes=len(data),
        data=data,
    )
    db.add(row)
    db.commit()
    return row.id


# --- Outlook ---


def test_outlook_asks_to_send_and_never_to_read(client: TestClient) -> None:
    url = client.post("/mailbox/connect/start", json={"provider": "outlook"}).json()["url"]
    assert url.startswith("https://login.microsoftonline.com/common/oauth2/v2.0/authorize?")
    query = parse_qs(urlsplit(url).query)
    assert query["scope"] == [
        "openid email profile offline_access https://graph.microsoft.com/Mail.Send"
    ]
    assert query["redirect_uri"] == ["https://app.example/auth/outlook"]


def test_sends_from_outlook_with_the_resume(
    client: TestClient, microsoft: FakeMicrosoft, db_session: Session, application: Application
) -> None:
    connected = connect_outlook(client, microsoft).json()
    assert connected["providers"] == ["outlook", "icloud", "yahoo"]
    assert connected["mailboxes"][0]["email"] == "sam@outlook.example"
    sent = send(client, application, resume_id=resume(db_session, application))
    assert sent.json() == {"state": "SENT"}
    (message,) = microsoft.sent
    assert message["toRecipients"] == [{"emailAddress": {"address": "jobs@nimbus.example"}}]
    assert message["body"] == {"contentType": "Text", "content": "Hello,\n\n¿Any news? 🐻"}
    (file,) = message["attachments"]
    assert (file["name"], base64.b64decode(file["contentBytes"])) == ("sam.pdf", b"%PDF-\xff")
    # Outlook fills in the real sender: the address in the ID token may be an old one.
    assert "from" not in message


def test_each_outlook_email_uses_the_key_the_last_one_brought(
    client: TestClient, microsoft: FakeMicrosoft, application: Application
) -> None:
    connect_outlook(client, microsoft)
    first = send(client, application)
    assert first.json() == {"state": "SENT"}
    asked = send(client, application, request_key="second-000000001").json()["detail"]
    send(client, application, request_key="second-000000001", after_email=asked["email_id"])
    assert microsoft.keys == ["key-1", "key-2"]


@pytest.mark.parametrize(
    "claims",
    [
        {"iss": "https://evil.example/v2.0"},
        {"aud": "another-app"},
        {"nonce": "another"},
        {"preferred_username": "no address"},
        {"exp": datetime(2020, 1, 1, tzinfo=UTC)},
    ],
)
def test_an_answer_that_is_not_for_us_connects_nothing(
    client: TestClient, microsoft: FakeMicrosoft, claims: dict[str, Any]
) -> None:
    assert connect_outlook(client, microsoft, **claims).status_code == 502
    assert client.get("/mailbox").json()["mailboxes"] == []


def test_outlook_without_permission_to_send(client: TestClient, microsoft: FakeMicrosoft) -> None:
    microsoft.scope = "openid email"
    refused = connect_outlook(client, microsoft)
    assert (refused.status_code, refused.json()["detail"]) == (403, "permission")


@pytest.mark.parametrize(
    ("answer", "status", "detail"),
    [(httpx.Response(400), 502, "not_sent"), (httpx.Response(401), 409, "not_connected")],
)
def test_outlook_refuses(
    client: TestClient,
    microsoft: FakeMicrosoft,
    application: Application,
    answer: httpx.Response,
    status: int,
    detail: str,
) -> None:
    connect_outlook(client, microsoft)
    microsoft.on_send = lambda: answer
    refused = send(client, application)
    assert (refused.status_code, refused.json()["detail"]) == (status, detail)


def test_outlook_permission_taken_back(
    client: TestClient, microsoft: FakeMicrosoft, application: Application
) -> None:
    connect_outlook(client, microsoft)
    microsoft.refresh = httpx.Response(400, json={"error": "invalid_grant"})
    assert send(client, application).json()["detail"] == "not_connected"
    assert client.get("/mailbox").json()["mailboxes"] == []
    assert microsoft.sent == []


def test_outlook_lost_answer_is_never_tried_again(
    client: TestClient, microsoft: FakeMicrosoft, application: Application
) -> None:
    connect_outlook(client, microsoft)

    def lost() -> httpx.Response:
        raise httpx.ReadTimeout("no answer")

    microsoft.on_send = lost
    for _ in range(2):
        assert send(client, application).json()["state"] == "UNKNOWN"
    assert len(microsoft.sent) == 1


def test_a_resume_too_big_for_outlook_sends_nothing(
    client: TestClient, microsoft: FakeMicrosoft, db_session: Session, application: Application
) -> None:
    connect_outlook(client, microsoft)
    big = resume(db_session, application, b"%PDF-" + b"0" * 3 * 1024 * 1024)
    refused = send(client, application, resume_id=big)
    assert refused.status_code == 413
    assert "3 MB" in refused.json()["detail"]
    assert microsoft.sent == []
    # Nothing was tried, so the same email can go out without it.
    assert send(client, application).json() == {"state": "SENT"}


def test_several_mailboxes_stay_connected_and_each_can_send(
    client: TestClient, microsoft: FakeMicrosoft, server: FakeServer, application: Application
) -> None:
    connect_outlook(client, microsoft)
    connect_outlook(client, microsoft, preferred_username="work@outlook.example")
    mailboxes = connect_password(client).json()["mailboxes"]
    assert [(row["provider"], row["email"]) for row in mailboxes] == [
        ("outlook", "sam@outlook.example"),
        ("outlook", "work@outlook.example"),
        ("icloud", "sam@icloud.com"),
    ]
    earlier = None
    for number, row in enumerate(mailboxes):
        this = {"mailbox": row, "request_key": f"0123456789abcdef-{number}"}
        if number:  # a second email to the same company needs a yes
            earlier = send(client, application, **this).json()["detail"]["email_id"]
        assert send(client, application, **this, after_email=earlier).json() == {"state": "SENT"}
    assert (len(microsoft.sent), len(server.sent)) == (2, 1)

    assert client.delete(f"/mailbox/{mailboxes[1]['id']}").status_code == 204
    assert client.get("/mailbox").json()["mailboxes"] == [mailboxes[0], mailboxes[2]]


def test_only_a_gmail_key_is_given_back(
    client: TestClient, microsoft: FakeMicrosoft, db_session: Session, user: User
) -> None:
    key = Fernet(settings.mailbox_encryption_key).encrypt(b"gmail-key")
    gmail = MailboxConnection(
        user_id=user.id,
        provider=MailProvider.GMAIL,
        email="sam@gmail.example",
        refresh_token=key,
    )
    db_session.add(gmail)
    db_session.commit()
    # Gmail is off on this server, so it isn't offered as connected.
    assert client.get("/mailbox").json()["mailboxes"] == []
    outlook = connect_outlook(client, microsoft).json()["mailboxes"][0]
    assert microsoft.revoked == []
    # Microsoft has nothing to give back to, and Google must not get its key.
    assert client.delete(f"/mailbox/{outlook['id']}").status_code == 204
    assert microsoft.revoked == []
    assert client.delete(f"/mailbox/{gmail.id}").status_code == 204
    assert microsoft.revoked == ["gmail-key"]


# --- iCloud and Yahoo ---


@pytest.mark.parametrize("provider", ["icloud", "yahoo"])
def test_sends_with_an_app_password_and_a_copy_to_you(
    client: TestClient,
    microsoft: FakeMicrosoft,
    server: FakeServer,
    db_session: Session,
    application: Application,
    provider: str,
) -> None:
    connected = connect_password(client, provider=provider, password=" abcd-efgh- ijkl-mnop ")
    assert connected.json()["mailboxes"][0]["provider"] == provider
    row = db_session.scalars(select(MailboxConnection)).one()
    assert APP_PASSWORD.encode() not in row.refresh_token

    sent = send(client, application, resume_id=resume(db_session, application))
    assert sent.json() == {"state": "SENT"}
    ((sender, to, raw),) = server.sent
    assert (sender, to) == ("sam@icloud.com", ["jobs@nimbus.example", "sam@icloud.com"])
    message = message_from_bytes(raw, policy=default)
    assert message["From"] == "Sam Lee <sam@icloud.com>"
    # The company doesn't see that a copy went to you.
    assert (message["To"], message["Cc"], message["Bcc"]) == ("jobs@nimbus.example", None, None)


def test_a_wrong_password_keeps_nothing(
    client: TestClient, microsoft: FakeMicrosoft, server: FakeServer
) -> None:
    refused = connect_password(client, password="wrong")
    assert (refused.status_code, refused.json()["detail"]) == (400, "wrong_password")
    assert client.get("/mailbox").json()["mailboxes"] == []


def test_password_tries_are_limited(
    client: TestClient, microsoft: FakeMicrosoft, server: FakeServer
) -> None:
    for _ in range(mailbox_api.PASSWORD_TRIES_PER_HOUR):
        assert connect_password(client, password="wrong").status_code == 400
    assert connect_password(client).status_code == 429


def test_an_unreachable_server_is_not_a_wrong_password(
    client: TestClient, microsoft: FakeMicrosoft, monkeypatch: pytest.MonkeyPatch
) -> None:
    def blocked(provider: str) -> smtplib.SMTP:
        raise TimeoutError

    monkeypatch.setattr(smtp_send, "_open", blocked)
    refused = connect_password(client)
    assert (refused.status_code, refused.json()["detail"]) == (502, "provider")


def test_a_deleted_app_password_asks_to_connect_again(
    client: TestClient, microsoft: FakeMicrosoft, server: FakeServer, application: Application
) -> None:
    connect_password(client)
    server.password = "a new one"
    assert send(client, application).json()["detail"] == "not_connected"
    assert client.get("/mailbox").json()["mailboxes"] == []


def _raises(error: Exception) -> Callable[[], dict[str, Any]]:
    def answer() -> dict[str, Any]:
        raise error

    return answer


@pytest.mark.parametrize(
    "answer",
    [
        _raises(smtplib.SMTPDataError(554, b"spam")),
        _raises(smtplib.SMTPRecipientsRefused({})),
        # The copy to yourself went out, the email to the company didn't.
        lambda: {"jobs@nimbus.example": (550, b"nobody here")},
    ],
)
def test_a_refused_email_is_not_called_sent(
    client: TestClient,
    microsoft: FakeMicrosoft,
    server: FakeServer,
    application: Application,
    answer: Callable[[], dict[str, Any]],
) -> None:
    connect_password(client)
    server.answer = answer
    refused = send(client, application)
    assert (refused.status_code, refused.json()["detail"]) == (502, "not_sent")


def test_a_connection_lost_while_sending_is_never_tried_again(
    client: TestClient, microsoft: FakeMicrosoft, server: FakeServer, application: Application
) -> None:
    connect_password(client)
    server.answer = _raises(smtplib.SMTPServerDisconnected("gone"))
    for _ in range(2):
        assert send(client, application).json()["state"] == "UNKNOWN"
    assert len(server.sent) == 1


def test_a_server_that_is_busy_keeps_the_app_password(
    client: TestClient,
    microsoft: FakeMicrosoft,
    server: FakeServer,
    application: Application,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    connect_password(client)

    def busy(email: str, password: str) -> None:
        raise smtplib.SMTPAuthenticationError(454, b"try later")

    with monkeypatch.context() as patch:
        patch.setattr(server, "login", busy)
        assert connect_password(client).json()["detail"] == "provider"
        refused = send(client, application)
        assert (refused.status_code, refused.json()["detail"]) == (502, "not_sent")
    # Still connected.
    later = send(client, application, request_key="0123456789abcdef-2")
    assert later.json()["state"] == "SENT"


def test_an_address_with_other_letters_travels_in_its_plain_form(
    client: TestClient, microsoft: FakeMicrosoft, server: FakeServer, application: Application
) -> None:
    connect_password(client)
    plain = "jobs@xn--bro-hoa.de"
    # Refused under that form, it doesn't count as sent.
    server.answer = lambda: {plain: (550, b"nobody here")}
    refused = send(client, application, to="jobs@büro.de")
    assert (refused.status_code, refused.json()["detail"]) == (502, "not_sent")

    server.answer = lambda: {}
    sent = send(client, application, to="jobs@büro.de", request_key="0123456789abcdef-2")
    assert sent.json()["state"] == "SENT"
    _, to, message = server.sent[-1]
    assert to[0] == plain
    assert message_from_bytes(message, policy=default)["To"] == plain


def test_sends_only_from_the_mailbox_they_confirmed(
    client: TestClient, microsoft: FakeMicrosoft, server: FakeServer, application: Application
) -> None:
    shown = connect_password(client).json()["mailboxes"][0]
    seen = {"provider": shown["provider"], "email": shown["email"]}
    for other in ({"provider": "gmail"}, {"email": "old@icloud.com"}):
        refused = send(client, application, mailbox=seen | other)
        assert (refused.status_code, refused.json()["detail"]) == (409, "not_connected")
    assert server.sent == []
    assert send(client, application, mailbox=seen).json()["state"] == "SENT"


def test_only_what_is_turned_on(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "smtp_sending_enabled", False)
    assert client.get("/mailbox").json()["providers"] == ["outlook"]
    assert connect_password(client).status_code == 404
    assert client.post("/mailbox/connect/start", json={"provider": "gmail"}).status_code == 404
    # An app password is never asked for where there is a permission that only sends.
    assert connect_password(client, provider="outlook").status_code == 422


def test_production_needs_complete_settings() -> None:
    def about_sending(**values: Any) -> list[str]:
        problems = production_problems(Settings(_env_file=None, **values))
        return [p for p in problems if "_SEND_CLIENT_ID" in p or "MAILBOX_ENCRYPTION_KEY" in p]

    key = Fernet.generate_key().decode()
    both = {"outlook_send_client_id": "a", "outlook_send_client_secret": "b"}
    assert about_sending() == []
    assert about_sending(**both, mailbox_encryption_key=key) == []
    assert about_sending(smtp_sending_enabled=True, mailbox_encryption_key=key) == []
    assert len(about_sending(outlook_send_client_id="a", mailbox_encryption_key=key)) == 1
    assert len(about_sending(**both)) == 1
    assert len(about_sending(mailbox_encryption_key=key)) == 1

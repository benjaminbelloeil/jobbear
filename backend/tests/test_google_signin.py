"""Sign in with Google (6.15). Google is a fake transport; nothing leaves the machine."""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import parse_qs, urlsplit

import httpx
import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api import auth as auth_api
from app.config import settings
from app.integrations import google_signin as google
from app.models import User
from app.services import google_signin
from app.services.auth import create_access_token, decode_access_token
from app.services.rate_limit import RateLimiter
from tests.auth_utils import TEST_ADMIN_EMAIL

CLIENT_ID = "client-123.apps.googleusercontent.com"


@pytest.fixture(autouse=True)
def known_settings(auth_settings: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "google_signin_client_id", CLIENT_ID)
    monkeypatch.setattr(settings, "google_signin_client_secret", "not-a-real-secret")
    monkeypatch.setattr(settings, "app_url", "https://app.example")
    monkeypatch.setattr(settings, "signup_open", False)
    monkeypatch.setattr(settings, "magic_link_max_per_ip_per_hour", 30)
    monkeypatch.setattr(auth_api, "google_sign_ins", RateLimiter(timedelta(hours=1)))


class FakeGoogle:
    """Answers the token call with an ID token built from `claims`, and records the call."""

    def __init__(self) -> None:
        self.claims: dict[str, Any] = {}
        self.sent: dict[str, str] = {}
        self.status = 200

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.sent = {k: v[0] for k, v in parse_qs(request.content.decode()).items()}
        if self.status != 200:
            return httpx.Response(self.status, json={"error": "invalid_grant"})
        token = jwt.encode(self.claims, "k" * 32, algorithm="HS256")
        return httpx.Response(200, json={"id_token": token})


@pytest.fixture
def fake(monkeypatch: pytest.MonkeyPatch) -> FakeGoogle:
    handler = FakeGoogle()
    real = google.fetch_identity
    client = httpx.Client(transport=httpx.MockTransport(handler))
    monkeypatch.setattr(auth_api, "fetch_identity", lambda s, **kw: real(s, client=client, **kw))
    return handler


SignIn = Callable[..., httpx.Response]


@pytest.fixture
def sign_in(anon_client: TestClient, fake: FakeGoogle) -> SignIn:
    """The whole trip. Keyword arguments replace claims in Google's ID token."""

    def run(address: str, /, sub: str = "google-1", **claims: Any) -> httpx.Response:
        begun = anon_client.post("/auth/google/start").json()
        query = parse_qs(urlsplit(begun["url"]).query)
        fake.claims = {
            "iss": "https://accounts.google.com",
            "aud": CLIENT_ID,
            "exp": datetime.now(UTC) + timedelta(hours=1),
            "sub": sub,
            "email": address,
            "email_verified": True,
            "nonce": query["nonce"][0],
            **claims,
        }
        response: httpx.Response = anon_client.post(  # type: ignore[assignment]
            "/auth/google/finish",
            json={"code": "one-time", "state": query["state"][0], "flow": begun["flow"]},
        )
        return response

    return run


def signed_in_as(response: httpx.Response) -> int:
    assert response.status_code == 200, response.text
    return int(decode_access_token(response.json()["access_token"]))


def users(db: Session) -> int:
    return db.scalar(select(func.count()).select_from(User)) or 0


# --- Which account ---


def test_same_email_opens_the_existing_account(
    sign_in: SignIn, user: User, db_session: Session
) -> None:
    before = users(db_session)

    assert signed_in_as(sign_in("Admin@Example.com")) == user.id

    db_session.refresh(user)
    assert (user.google_sub, users(db_session)) == ("google-1", before)
    assert user.last_login_at is not None


def test_a_changed_google_email_still_opens_the_same_account(
    sign_in: SignIn, user: User, db_session: Session
) -> None:
    sign_in(TEST_ADMIN_EMAIL)

    assert signed_in_as(sign_in("new-name@example.com")) == user.id

    db_session.refresh(user)
    assert user.email == TEST_ADMIN_EMAIL  # links and receipts keep going there


def test_another_google_account_cannot_take_over_a_linked_one(sign_in: SignIn, user: User) -> None:
    sign_in(TEST_ADMIN_EMAIL)

    refused = sign_in(TEST_ADMIN_EMAIL, sub="google-2")

    assert (refused.status_code, refused.json()["detail"]) == (409, "linked")


def test_new_people_get_an_account_only_while_sign_up_is_open(
    sign_in: SignIn, user: User, db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    before = users(db_session)
    refused = sign_in("new@example.com")
    assert (refused.status_code, refused.json()["detail"]) == (403, "no_account")
    assert users(db_session) == before

    monkeypatch.setattr(settings, "signup_open", True)
    created = db_session.get(User, signed_in_as(sign_in("new@example.com")))
    assert created is not None and created.email == "new@example.com"


@pytest.mark.parametrize("verified", [False, None, "true"])
def test_an_unverified_email_is_refused(sign_in: SignIn, user: User, verified: object) -> None:
    refused = sign_in(TEST_ADMIN_EMAIL, email_verified=verified)

    assert (refused.status_code, refused.json()["detail"]) == (403, "unverified")


# --- Forged or broken callbacks ---


@pytest.mark.parametrize(
    "claims",
    [
        {"aud": "someone-elses-client"},
        {"iss": "https://evil.example"},
        {"exp": datetime(2020, 1, 1, tzinfo=UTC)},
        {"nonce": "from-another-sign-in"},
        {"email": None},
        {"sub": ""},
    ],
)
def test_an_id_token_that_is_not_for_this_sign_in_is_refused(
    sign_in: SignIn, user: User, claims: dict[str, Any]
) -> None:
    refused = sign_in(TEST_ADMIN_EMAIL, **claims)

    assert (refused.status_code, refused.json()["detail"]) == (502, "google")


def test_a_callback_this_browser_did_not_start_never_reaches_google(
    anon_client: TestClient, fake: FakeGoogle
) -> None:
    mine = anon_client.post("/auth/google/start").json()
    theirs = parse_qs(urlsplit(anon_client.post("/auth/google/start").json()["url"]).query)
    session = create_access_token("1")

    for state, flow in [
        (theirs["state"][0], mine["flow"]),  # their link, my browser
        (theirs["state"][0], "made-up"),
        ("é", mine["flow"]),
        (theirs["state"][0], session),  # a session is not a flow
    ]:
        refused = anon_client.post(
            "/auth/google/finish", json={"code": "stolen", "state": state, "flow": flow}
        )
        assert (refused.status_code, refused.json()["detail"]) == (400, "expired")
    assert fake.sent == {}


def test_a_flow_runs_out_and_is_not_a_session(db_session: Session) -> None:
    old = google_signin.start(settings, now=datetime.now(UTC) - timedelta(minutes=11))
    state = parse_qs(urlsplit(old.url).query)["state"][0]

    def never(*_: str) -> google.GoogleIdentity:
        raise AssertionError("asked Google")

    with pytest.raises(google_signin.InvalidFlowError):
        google_signin.finish(
            db_session,
            settings,
            code="c",
            state=state,
            flow=old.flow,
            now=datetime.now(UTC),
            fetch=never,
        )
    fresh = google_signin.start(settings, now=datetime.now(UTC))
    with pytest.raises(jwt.InvalidTokenError):
        decode_access_token(fresh.flow)


def test_google_refusing_the_code(sign_in: SignIn, fake: FakeGoogle) -> None:
    fake.status = 400

    refused = sign_in(TEST_ADMIN_EMAIL)

    assert (refused.status_code, refused.json()["detail"]) == (502, "google")


# --- What goes to Google ---


def test_asks_only_for_who_you_are_and_proves_it_with_pkce(
    anon_client: TestClient, sign_in: SignIn, fake: FakeGoogle, user: User
) -> None:
    query = parse_qs(urlsplit(anon_client.post("/auth/google/start").json()["url"]).query)
    assert query["scope"] == ["openid email profile"]
    assert query["code_challenge_method"] == ["S256"]
    assert query["redirect_uri"] == ["https://app.example/auth/google"]

    sign_in(TEST_ADMIN_EMAIL)
    assert fake.sent["code"] == "one-time"
    assert len(fake.sent["code_verifier"]) >= 43
    assert fake.sent["redirect_uri"] == "https://app.example/auth/google"


# --- Switched off, and limits ---


def test_without_a_google_client_there_is_no_google_sign_in(
    anon_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert anon_client.get("/auth/methods").json() == {"google": True}
    monkeypatch.setattr(settings, "google_signin_client_secret", "")

    assert anon_client.get("/auth/methods").json() == {"google": False}
    assert anon_client.post("/auth/google/start").status_code == 404
    body = {"code": "c", "state": "s", "flow": "f"}
    assert anon_client.post("/auth/google/finish", json=body).status_code == 404


def test_one_visitor_cannot_try_forever(
    anon_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "magic_link_max_per_ip_per_hour", 2)
    body = {"code": "c", "state": "s", "flow": "f"}

    codes = [anon_client.post("/auth/google/finish", json=body).status_code for _ in range(3)]

    assert codes == [400, 400, 429]

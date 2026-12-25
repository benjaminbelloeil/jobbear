"""Which link a new account came from: jobbear.org/?from=reddit → users.signup_source."""

from datetime import UTC, datetime
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api import auth as auth_api
from app.config import settings
from app.integrations.google_signin import GoogleIdentity
from app.models import LoginToken, User
from app.schemas.auth import clean_source
from app.services import google_signin
from app.services.magic_link import request_link, verify

NOW = datetime(2026, 12, 25, 12, 0, tzinfo=UTC)
NEW = "new@example.com"


@pytest.fixture(autouse=True)
def open_sign_up(auth_settings: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "signup_open", True)
    monkeypatch.setattr(settings, "email_provider", "log")
    monkeypatch.setattr(settings, "app_url", "https://app.example")
    monkeypatch.setattr(settings, "google_signin_client_id", "client-123")
    monkeypatch.setattr(settings, "google_signin_client_secret", "not-a-real-secret")


def sign_in_by_email(db: Session, source: str | None) -> User:
    links: list[str] = []
    request_link(
        db,
        settings,
        NEW,
        now=NOW,
        send=lambda _, link: links.append(link),
        send_no_account=lambda *_: None,
        source=source,
    )
    return verify(db, parse_qs(urlsplit(links[0]).query)["token"][0], now=NOW)


def sign_in_with_google(db: Session, source: str | None) -> User:
    begun = google_signin.start(settings, now=datetime.now(UTC))
    return google_signin.finish(
        db,
        settings,
        code="code",
        state=parse_qs(urlsplit(begun.url).query)["state"][0],
        flow=begun.flow,
        now=NOW,
        fetch=lambda *_: GoogleIdentity(sub="google-1", email=NEW, email_verified=True),
        source=source,
    )


@pytest.mark.parametrize("sign_in", [sign_in_by_email, sign_in_with_google])
def test_a_new_account_remembers_its_link(db_session: Session, sign_in) -> None:  # type: ignore[no-untyped-def]
    assert sign_in(db_session, "reddit").signup_source == "reddit"


@pytest.mark.parametrize("sign_in", [sign_in_by_email, sign_in_with_google])
@pytest.mark.parametrize("first", ["reddit", None])
def test_signing_in_again_never_changes_it(  # type: ignore[no-untyped-def]
    db_session: Session, sign_in, first: str | None
) -> None:
    sign_in(db_session, first)
    user = sign_in(db_session, "linkedin")
    db_session.refresh(user)
    assert user.signup_source == first


def test_the_form_sends_it_with_the_link(anon_client: TestClient, db_session: Session) -> None:
    sent = anon_client.post("/auth/magic-link", json={"email": NEW, "source": " Reddit "})

    assert sent.status_code == 202
    assert db_session.scalars(select(LoginToken)).one().signup_source == "reddit"


def test_google_sends_it_when_coming_back(
    anon_client: TestClient, db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    identity = GoogleIdentity(sub="google-1", email=NEW, email_verified=True)
    monkeypatch.setattr(auth_api, "fetch_identity", lambda *_, **__: identity)
    begun = anon_client.post("/auth/google/start").json()
    state = parse_qs(urlsplit(begun["url"]).query)["state"][0]

    done = anon_client.post(
        "/auth/google/finish",
        json={"code": "c", "state": state, "flow": begun["flow"], "source": "uni"},
    )

    assert done.status_code == 200
    assert db_session.scalars(select(User).where(User.email == NEW)).one().signup_source == "uni"


@pytest.mark.parametrize("odd", ["<script>", "a b", "x" * 41, "", 7, {"a": 1}, None])
def test_an_odd_tag_is_dropped_and_never_stops_a_sign_in(
    anon_client: TestClient, db_session: Session, odd: object
) -> None:
    sent = anon_client.post("/auth/magic-link", json={"email": NEW, "source": odd})

    assert sent.status_code == 202
    assert db_session.scalars(select(LoginToken)).one().signup_source is None


def test_the_longest_tag_fits() -> None:
    assert clean_source("x" * 40) == "x" * 40

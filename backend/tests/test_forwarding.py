"""Per-user forwarding addresses (6.8e): routing, Gmail's confirmation email, the API."""

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Email, User
from app.models.user import INBOUND_TOKEN_LENGTH, new_inbound_token
from app.services.forwarding import (
    UnknownRecipientError,
    inbound_address,
    parse_gmail_confirmation,
    resolve_recipient,
    user_for_recipient,
)

FIXTURE = Path(__file__).parent / "fixtures" / "inbound_email.json"
SECRET = "test-inbound-secret"
DOMAIN = "in.jobbear.test"
URL = "/emails/inbound"
HEADERS = {"X-Inbound-Secret": SECRET}

GMAIL_LINK = "https://mail-settings.google.com/mail/vf-%5BANGjdJ8abc%5D-xyz123"
GMAIL_SUBJECT = "(#123456789) Gmail Forwarding Confirmation - Receive Mail from you@gmail.com"
GMAIL_BODY = (
    "you@gmail.com has requested to automatically forward mail to your email address.\n"
    f"Confirmation code: 123456789\nTo allow forwarding, click the link below:\n{GMAIL_LINK}\n"
)


@pytest.fixture(autouse=True)
def inbound_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "inbound_email_secret", SECRET)
    monkeypatch.setattr(settings, "inbound_email_domain", DOMAIN)


@pytest.fixture
def payload() -> dict[str, Any]:
    data: dict[str, Any] = json.loads(FIXTURE.read_text())
    return data


def address(user: User) -> str:
    result = inbound_address(user, settings)
    assert result is not None
    return result


def emails_of(db: Session, user: User) -> int:
    query = select(func.count()).select_from(Email).where(Email.user_id == user.id)
    return db.scalar(query) or 0


def no_owner() -> User:
    raise AssertionError("the owner must not be looked up when per-user addresses are on")


# --- Tokens and addresses -----------------------------------------------------------------


def test_tokens_are_random_and_avoid_look_alikes() -> None:
    tokens = {new_inbound_token() for _ in range(200)}
    assert len(tokens) == 200
    for token in tokens:
        assert len(token) == INBOUND_TOKEN_LENGTH
        assert not set(token) & set("01lo")


def test_every_user_gets_a_token(user: User, other_user: User) -> None:
    assert user.inbound_token != other_user.inbound_token
    assert address(user) == f"u-{user.inbound_token}@{DOMAIN}"


def test_no_address_without_a_domain(monkeypatch: pytest.MonkeyPatch, user: User) -> None:
    monkeypatch.setattr(settings, "inbound_email_domain", "")
    assert inbound_address(user, settings) is None


# --- Which account an email belongs to ------------------------------------------------------


def test_recipient_matching_ignores_case_display_name_and_plus_tag(
    db_session: Session, user: User
) -> None:
    token = user.inbound_token
    for recipient in (
        f"u-{token}@{DOMAIN}",
        f"U-{token.upper()}@{DOMAIN.upper()}",
        f'"JobBear" <u-{token}@{DOMAIN}>',
        f"u-{token}+jobs@{DOMAIN}",
    ):
        assert user_for_recipient(db_session, settings, recipient) == user, recipient


@pytest.mark.parametrize(
    "recipient",
    [
        "u-aaaaaaaaaaaa@in.jobbear.test",  # right shape, nobody's token
        "u-short@in.jobbear.test",
        "someone@in.jobbear.test",
        "u-{token}@evil.test",  # a real token on another domain
    ],
)
def test_unknown_recipients_match_nobody(db_session: Session, user: User, recipient: str) -> None:
    recipient = recipient.format(token=user.inbound_token)
    assert user_for_recipient(db_session, settings, recipient) is None


def test_with_a_domain_unknown_or_missing_recipient_is_refused(
    db_session: Session, user: User
) -> None:
    with pytest.raises(UnknownRecipientError):
        resolve_recipient(db_session, settings, None, no_owner)
    with pytest.raises(UnknownRecipientError):
        resolve_recipient(db_session, settings, f"u-aaaaaaaaaaaa@{DOMAIN}", no_owner)
    assert resolve_recipient(db_session, settings, address(user), no_owner) == user


def test_without_a_domain_everything_goes_to_the_owner(
    monkeypatch: pytest.MonkeyPatch, db_session: Session, user: User
) -> None:
    monkeypatch.setattr(settings, "inbound_email_domain", "")
    assert resolve_recipient(db_session, settings, None, lambda: user) == user
    assert resolve_recipient(db_session, settings, "anything@x.test", lambda: user) == user


# --- The inbound endpoint -----------------------------------------------------------------


def test_email_lands_only_in_the_recipients_account(
    anon_client: TestClient,
    db_session: Session,
    payload: dict[str, Any],
    user: User,
    other_user: User,
) -> None:
    response = anon_client.post(
        URL, json={**payload, "recipient": address(other_user)}, headers=HEADERS
    )

    assert response.status_code == 201
    assert emails_of(db_session, other_user) == 1
    assert emails_of(db_session, user) == 0


def test_unknown_recipient_gets_404_and_stores_nothing(
    anon_client: TestClient, db_session: Session, payload: dict[str, Any]
) -> None:
    for recipient in (f"u-aaaaaaaaaaaa@{DOMAIN}", None):
        body = {**payload, "recipient": recipient}
        assert anon_client.post(URL, json=body, headers=HEADERS).status_code == 404
    assert db_session.scalar(select(func.count()).select_from(Email)) == 0


def test_gmail_confirmation_is_kept_for_the_setup_page_not_the_inbox(
    anon_client: TestClient, db_session: Session, payload: dict[str, Any], user: User
) -> None:
    body = {
        **payload,
        "recipient": address(user),
        "sender": "Gmail Team <forwarding-noreply@google.com>",
        "subject": GMAIL_SUBJECT,
        "text": GMAIL_BODY,
    }

    response = anon_client.post(URL, json=body, headers=HEADERS)

    assert response.status_code == 200
    assert response.json()["stored"] is False
    assert emails_of(db_session, user) == 0
    db_session.refresh(user)
    assert user.forwarding_code == "123456789"
    assert user.forwarding_link == GMAIL_LINK
    assert user.forwarding_requested_at is not None


# --- Recognising Gmail's confirmation -------------------------------------------------------


def test_parse_confirmation_reads_code_and_link() -> None:
    found = parse_gmail_confirmation("forwarding-noreply@google.com", GMAIL_SUBJECT, GMAIL_BODY)
    assert found is not None
    assert (found.code, found.link) == ("123456789", GMAIL_LINK)


def test_parse_confirmation_code_from_body_when_subject_has_none() -> None:
    found = parse_gmail_confirmation("forwarding-noreply@google.com", "Confirm", GMAIL_BODY)
    assert found is not None and found.code == "123456789"


def test_other_senders_are_not_confirmations() -> None:
    assert parse_gmail_confirmation("recruiter@acme.test", GMAIL_SUBJECT, GMAIL_BODY) is None


def test_a_spoofed_confirmation_cannot_plant_a_foreign_link() -> None:
    body = "Confirmation code: 123456789\nhttps://evil.test/mail/vf-steal-your-login\n"
    assert parse_gmail_confirmation("forwarding-noreply@google.com", GMAIL_SUBJECT, body) is None


# --- GET /forwarding and POST /forwarding/rotate --------------------------------------------


def test_get_forwarding_shows_address_and_newest_email(
    anon_client: TestClient,
    client: TestClient,
    payload: dict[str, Any],
    user: User,
) -> None:
    before = client.get("/forwarding").json()
    assert before == {
        "enabled": True,
        "address": address(user),
        "confirmation": None,
        "last_email_at": None,
    }

    anon_client.post(URL, json={**payload, "recipient": address(user)}, headers=HEADERS)

    assert client.get("/forwarding").json()["last_email_at"] is not None


def test_get_forwarding_is_off_without_a_domain(
    monkeypatch: pytest.MonkeyPatch, client: TestClient
) -> None:
    monkeypatch.setattr(settings, "inbound_email_domain", "")
    body = client.get("/forwarding").json()
    assert (body["enabled"], body["address"]) == (False, None)


def test_rotate_retires_the_old_address(
    client: TestClient, anon_client: TestClient, payload: dict[str, Any], user: User
) -> None:
    old = address(user)

    new = client.post("/forwarding/rotate").json()["address"]

    assert new != old
    old_body = {**payload, "recipient": old}
    new_body = {**payload, "recipient": new}
    assert anon_client.post(URL, json=old_body, headers=HEADERS).status_code == 404
    assert anon_client.post(URL, json=new_body, headers=HEADERS).status_code == 201


def test_rotate_needs_a_domain(monkeypatch: pytest.MonkeyPatch, client: TestClient) -> None:
    monkeypatch.setattr(settings, "inbound_email_domain", "")
    assert client.post("/forwarding/rotate").status_code == 409


def test_forwarding_needs_sign_in(anon_client: TestClient) -> None:
    assert anon_client.get("/forwarding").status_code == 401

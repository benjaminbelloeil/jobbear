import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.models.email import Email
from app.services.email_intake import MAX_AI_TEXT, SNIPPET_LENGTH, ai_text, make_snippet

FIXTURE = Path(__file__).parent / "fixtures" / "inbound_email.json"
SECRET = "test-inbound-secret"
URL = "/emails/inbound"


@pytest.fixture(autouse=True)
def inbound_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "inbound_email_secret", SECRET)


@pytest.fixture
def payload() -> dict[str, Any]:
    data: dict[str, Any] = json.loads(FIXTURE.read_text())
    return data


def count_emails(db: Session) -> int:
    return db.scalar(select(func.count()).select_from(Email)) or 0


def test_new_email_is_stored_with_201(
    client: TestClient, db_session: Session, payload: dict[str, Any]
) -> None:
    response = client.post(URL, json=payload, headers={"X-Inbound-Secret": SECRET})

    assert response.status_code == 201
    body = response.json()
    assert body["stored"] is True
    email = db_session.get(Email, body["id"])
    assert email is not None
    assert email.message_id == payload["message_id"]
    assert email.sender == payload["sender"]
    assert email.subject == payload["subject"]
    assert email.received_at.isoformat() == payload["received_at"]
    assert email.snippet is not None
    assert email.snippet.startswith("Hi Alex, Thank you for applying")
    assert len(email.snippet) == SNIPPET_LENGTH
    assert email.application_id is None
    assert email.classification is None


def test_duplicate_message_id_stores_nothing_and_returns_200(
    client: TestClient, db_session: Session, payload: dict[str, Any]
) -> None:
    headers = {"X-Inbound-Secret": SECRET}
    first = client.post(URL, json=payload, headers=headers)
    second = client.post(URL, json=payload, headers=headers)

    assert first.status_code == 201
    assert second.status_code == 200
    assert second.json() == {"stored": False, "id": None}
    assert count_emails(db_session) == 1


def test_wrong_secret_returns_401(
    client: TestClient, db_session: Session, payload: dict[str, Any]
) -> None:
    response = client.post(URL, json=payload, headers={"X-Inbound-Secret": "nope"})

    assert response.status_code == 401
    assert count_emails(db_session) == 0


def test_missing_secret_returns_401(
    client: TestClient, db_session: Session, payload: dict[str, Any]
) -> None:
    response = client.post(URL, json=payload)

    assert response.status_code == 401
    assert count_emails(db_session) == 0


def test_empty_secret_setting_rejects_even_an_empty_header(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, payload: dict[str, Any]
) -> None:
    monkeypatch.setattr(settings, "inbound_email_secret", "")

    response = client.post(URL, json=payload, headers={"X-Inbound-Secret": ""})

    assert response.status_code == 401


def test_received_at_without_time_zone_is_rejected(
    client: TestClient, payload: dict[str, Any]
) -> None:
    payload["received_at"] = "2026-12-14T16:42:07"

    response = client.post(URL, json=payload, headers={"X-Inbound-Secret": SECRET})

    assert response.status_code == 422


def test_snippet_collapses_whitespace_and_handles_empty_body() -> None:
    assert make_snippet("  Hello\n\n  there\tfriend ") == "Hello there friend"
    assert make_snippet("   \n ") is None


def test_html_body_links_and_reply_to_are_stored(
    client: TestClient, db_session: Session, payload: dict[str, Any]
) -> None:
    payload |= {
        "text": "",
        "html": '<p>Thanks for applying!</p><a href="https://jobs.lever.co/nimbus/abc">Job</a>',
        "reply_to": "Sam <sam@nimbus.example>",
    }

    response = client.post(URL, json=payload, headers={"X-Inbound-Secret": SECRET})

    email = db_session.get(Email, response.json()["id"])
    assert email is not None
    assert email.body_text is not None
    assert email.body_text.startswith("Thanks for applying!")
    assert email.snippet is not None
    assert email.snippet.startswith("Thanks for applying!")
    assert email.links == ["https://jobs.lever.co/nimbus/abc"]
    assert email.reply_to == "Sam <sam@nimbus.example>"


def test_full_body_is_kept_beyond_the_snippet(
    client: TestClient, db_session: Session, payload: dict[str, Any]
) -> None:
    response = client.post(URL, json=payload, headers={"X-Inbound-Secret": SECRET})

    email = db_session.get(Email, response.json()["id"])
    assert email is not None
    assert email.body_text is not None
    assert len(email.body_text) > SNIPPET_LENGTH
    assert email.body_text.endswith("withdraw it from your candidate portal.")


def test_forwarded_email_is_stored_as_the_original(
    client: TestClient, db_session: Session, payload: dict[str, Any]
) -> None:
    payload |= {
        "sender": "Alex <alex@outlook.example>",
        "subject": "FW: Thank you for applying to Nimbus",
        "text": (
            "________________________________\r\n"
            "From: Nimbus Hiring Team <no-reply@nimbus.example>\r\n"
            "Sent: Sunday, October 4, 2026 9:04 PM\r\n"
            "Subject: Thank you for applying to Nimbus\r\n\r\n"
            "Hi Alex, thanks for applying."
        ),
    }

    response = client.post(URL, json=payload, headers={"X-Inbound-Secret": SECRET})

    email = db_session.get(Email, response.json()["id"])
    assert email is not None
    assert email.sender == "Nimbus Hiring Team <no-reply@nimbus.example>"
    assert email.subject == "Thank you for applying to Nimbus"
    assert email.body_text == "Hi Alex, thanks for applying."


@pytest.mark.parametrize(
    ("message_id", "forward", "mailbox"),
    [
        ("<AB1@DM5PR01.namprd01.prod.outlook.com>", True, "outlook"),
        ("<CAB1@mail.gmail.com>", True, "gmail"),
        ("<1@mail.example>", True, None),
        # Not a forward: a company that uses Outlook wrote it.
        ("<AB1@DM5PR01.namprd01.prod.outlook.com>", False, None),
    ],
)
def test_a_forward_says_which_mailbox_has_the_original(
    client: TestClient,
    db_session: Session,
    payload: dict[str, Any],
    message_id: str,
    forward: bool,
    mailbox: str | None,
) -> None:
    text = "From: Nimbus <no-reply@nimbus.example>\nSubject: Thanks\n\nHi" if forward else "Hi"
    payload |= {"message_id": message_id, "subject": "FW: Thanks" if forward else "Thanks"}
    payload["text"] = text
    response = client.post(URL, json=payload, headers={"X-Inbound-Secret": SECRET})
    email = db_session.get(Email, response.json()["id"])
    assert email is not None
    assert email.forwarded_from == mailbox


@pytest.mark.parametrize(
    "sender",
    ["LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>", "JOBALERTS-NOREPLY@LINKEDIN.COM"],
)
def test_job_alerts_are_not_stored(
    client: TestClient, db_session: Session, payload: dict[str, Any], sender: str
) -> None:
    payload["sender"] = sender

    response = client.post(URL, json=payload, headers={"X-Inbound-Secret": SECRET})

    assert response.status_code == 200
    assert response.json() == {"stored": False, "id": None}
    assert count_emails(db_session) == 0


def test_linkedin_application_confirmations_are_kept(
    client: TestClient, db_session: Session, payload: dict[str, Any]
) -> None:
    payload["sender"] = "LinkedIn <jobs-noreply@linkedin.com>"

    response = client.post(URL, json=payload, headers={"X-Inbound-Secret": SECRET})

    assert response.status_code == 201


def test_encoded_headers_are_stored_readable(
    client: TestClient, db_session: Session, payload: dict[str, Any]
) -> None:
    """Email headers carry accents encoded (RFC 2047); the AI and the inbox need the text."""
    payload["subject"] = "=?UTF-8?B?QWN0dWFsaXphY2nDs24gZGUgdHUgcG9zdHVsYWNpw7Nu?="
    payload["sender"] = "=?UTF-8?Q?Selecci=C3=B3n_ACME?= <rh@acme.mx>"
    payload["text"] = "Hola"

    response = client.post(URL, json=payload, headers={"X-Inbound-Secret": SECRET})

    email = db_session.get(Email, response.json()["id"])
    assert email is not None
    assert email.subject == "Actualización de tu postulación"
    assert email.sender == "Selección ACME <rh@acme.mx>"


def test_a_header_that_only_looks_encoded_is_kept(
    client: TestClient, db_session: Session, payload: dict[str, Any]
) -> None:
    payload["subject"] = "=?no-such-charset?B?!!!?= hello"

    response = client.post(URL, json=payload, headers={"X-Inbound-Secret": SECRET})

    email = db_session.get(Email, response.json()["id"])
    assert email is not None
    assert email.subject == "=?no-such-charset?B?!!!?= hello"


def test_overlong_headers_are_stored_instead_of_bounced(
    client: TestClient, db_session: Session, payload: dict[str, Any]
) -> None:
    """A 422 makes the mail worker bounce the email, so it would be lost."""
    payload["subject"] = "s" * 3000
    payload["message_id"] = f"<{'m' * 400}@example.com>"
    headers = {"X-Inbound-Secret": SECRET}

    first = client.post(URL, json=payload, headers=headers)
    again = client.post(URL, json=payload, headers=headers)

    assert first.status_code == 201
    assert again.json() == {"stored": False, "id": None}  # still recognised as the same email
    email = db_session.get(Email, first.json()["id"])
    assert email is not None
    assert email.subject == "s" * 1000


def test_a_broken_link_or_hidden_character_does_not_lose_the_email(
    client: TestClient, db_session: Session, payload: dict[str, Any]
) -> None:
    # Postgres can't store NUL, and half an emoji (the receiver cuts long bodies) isn't text.
    payload |= {
        "subject": "Hi\x00 there",
        "text": "Thanks\x00 for applying \ud83d",
        "html": '<a href="https://[unsubscribe_url]">x</a>',
    }
    response = client.post(
        URL,
        content=json.dumps(payload),
        headers={"X-Inbound-Secret": SECRET, "Content-Type": "application/json"},
    )
    assert response.status_code == 201
    email = db_session.get(Email, response.json()["id"])
    assert email is not None
    assert (email.subject, email.body_text) == ("Hi there", "Thanks for applying")


def test_a_forward_keeps_the_day_the_original_was_sent(
    client: TestClient, db_session: Session, payload: dict[str, Any]
) -> None:
    payload |= {
        "subject": "Fwd: Thanks",
        "received_at": "2026-12-01T10:00:00+00:00",
        "html": "",
        "text": "---------- Forwarded message ---------\nFrom: Nimbus <a@nimbus.example>\n"
        "Date: Mon, Nov 9, 2026 at 9:12 AM\nSubject: Thanks\n\nHi",
    }
    response = client.post(URL, json=payload, headers={"X-Inbound-Secret": SECRET})
    email = db_session.get(Email, response.json()["id"])
    assert email is not None
    assert email.received_at.isoformat() == "2026-11-09T09:12:00+00:00"

    # A date in the future is wrong: the arrival is the best we know.
    payload |= {"message_id": "<2@x>", "text": payload["text"].replace("2026", "2027")}
    response = client.post(URL, json=payload, headers={"X-Inbound-Secret": SECRET})
    email = db_session.get(Email, response.json()["id"])
    assert email is not None
    assert email.received_at.isoformat() == payload["received_at"]


def test_the_ai_gets_the_start_unless_the_switch_is_on() -> None:
    body = "Hi Alex, " + "thanks for applying. " * 60
    body += "See https://acme.example/x We chose others."
    email = Email(body_text=body, snippet=make_snippet(body))

    assert ai_text(email, full=False) == email.snippet
    assert ai_text(email, full=True).endswith("See We chose others.")


def test_the_whole_email_still_has_a_limit_and_a_fallback() -> None:
    huge = Email(body_text="a" * (MAX_AI_TEXT + 5), snippet="a")
    old = Email(body_text=None, snippet="Only the start was kept.")

    assert len(ai_text(huge, full=True)) == MAX_AI_TEXT
    assert ai_text(old, full=True) == "Only the start was kept."

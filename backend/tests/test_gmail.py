"""Tests for the read-only Gmail client and services.gmail_sync. No real Google API calls:
`FakeGmail` stands in for the googleapiclient service."""

import base64
import re
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations.gmail_client import (
    GmailNotConnectedError,
    build_query,
    get_message,
    list_message_ids,
    load_credentials,
    parse_message,
)
from app.models import Email
from app.services.gmail_sync import OVERLAP, default_gmail_query, fetch_gmail, fetch_since
from tests.conftest import default_user

NOW = datetime(2026, 12, 16, 12, 0, tzinfo=UTC)


def _b64(text: str) -> str:
    return base64.urlsafe_b64encode(text.encode()).decode().rstrip("=")


def raw_message(
    gmail_id: str,
    *,
    received_at: datetime = NOW - timedelta(hours=1),
    message_id: str | None = None,
    subject: str = "Your application to Nimbus Widgets",
    sender: str = "Nimbus via Greenhouse <no-reply@greenhouse.io>",
) -> dict[str, Any]:
    headers = [
        {"name": "From", "value": sender},
        {"name": "Subject", "value": subject},
        {"name": "Reply-To", "value": "Sam Recruiter <sam@nimbus.example>"},
    ]
    if message_id is not None:
        headers.append({"name": "Message-ID", "value": message_id})
    return {
        "id": gmail_id,
        "internalDate": str(int(received_at.timestamp() * 1000)),
        "payload": {
            "mimeType": "multipart/mixed",
            "headers": headers,
            "parts": [
                {
                    "mimeType": "multipart/alternative",
                    "parts": [
                        {"mimeType": "text/plain", "body": {"data": _b64("Thanks for applying.")}},
                        {
                            "mimeType": "text/html",
                            "body": {
                                "data": _b64(
                                    '<p>Thanks</p><a href="https://nimbus.example/jobs/7">Job</a>'
                                )
                            },
                        },
                    ],
                },
                {
                    "mimeType": "text/plain",
                    "filename": "resume.txt",
                    "body": {"data": _b64("attachment, not body")},
                },
            ],
        },
    }


class _Call:
    def __init__(self, result: Any) -> None:
        self._result = result

    def execute(self, num_retries: int = 0) -> Any:
        assert num_retries > 0, "Gmail calls must retry rate limits"
        return self._result


class FakeGmail:
    """Just enough of service.users().messages() for list (paged) and get."""

    def __init__(self, stored: list[dict[str, Any]], page_size: int = 2) -> None:
        self._stored = stored  # newest first, like Gmail
        self.page_size = page_size
        self.queries: list[str] = []
        self.fetched: list[str] = []

    def users(self) -> "FakeGmail":
        return self

    def messages(self) -> "FakeGmail":
        return self

    def list(self, **kwargs: Any) -> _Call:
        # Google's parameter names are camelCase (userId, maxResults, pageToken).
        self.queries.append(kwargs["q"])
        start = int(kwargs.get("pageToken") or 0)
        size = min(self.page_size, kwargs["maxResults"])
        page = self._stored[start : start + size]
        result: dict[str, Any] = {"messages": [{"id": m["id"]} for m in page]}
        if start + size < len(self._stored):
            result["nextPageToken"] = str(start + size)
        return _Call(result)

    def get(self, **kwargs: Any) -> _Call:
        assert kwargs["format"] == "full"
        self.fetched.append(kwargs["id"])
        return _Call(next(m for m in self._stored if m["id"] == kwargs["id"]))


# --- gmail_client ---------------------------------------------------------------------


def test_parse_message_reads_headers_bodies_and_skips_attachments() -> None:
    message = parse_message(raw_message("g1", message_id="<abc@mail.example>"))
    assert message.message_id == "<abc@mail.example>"
    assert message.sender == "Nimbus via Greenhouse <no-reply@greenhouse.io>"
    assert message.reply_to == "Sam Recruiter <sam@nimbus.example>"
    assert message.text == "Thanks for applying."
    assert 'href="https://nimbus.example/jobs/7"' in message.html
    assert message.received_at == NOW - timedelta(hours=1)


def test_parse_message_without_message_id_gets_a_stable_stand_in() -> None:
    assert parse_message(raw_message("g9")).message_id == "<gmail-g9@jobbear.local>"


def test_build_query() -> None:
    since = datetime(2026, 12, 1, tzinfo=UTC)
    seconds = int(since.timestamp())
    assert build_query(since, "") == f"after:{seconds}"
    assert build_query(since, "from:x.com") == f"after:{seconds} (from:x.com)"


def test_list_message_ids_follows_pages_and_respects_the_limit() -> None:
    service = FakeGmail([raw_message(f"g{i}") for i in range(5)], page_size=2)
    assert list_message_ids(service, "q", limit=10) == ["g0", "g1", "g2", "g3", "g4"]
    assert list_message_ids(service, "q", limit=3) == ["g0", "g1", "g2"]


def test_load_credentials_without_token_never_opens_a_browser(tmp_path: Path) -> None:
    with pytest.raises(GmailNotConnectedError, match="gmail_login"):
        load_credentials(tmp_path / "client.json", tmp_path / "token.json")


def test_default_query_names_ats_senders_and_skips_promotions() -> None:
    query = default_gmail_query()
    assert "from:greenhouse.io" in query
    assert '"your application"' in query
    assert "-category:promotions" in query


def query_words(query: str) -> list[str]:
    """The words and phrases inside Gmail's OR group, without the from: senders."""
    group = query[query.index("{") + 1 : query.index("}")]
    return [
        (phrase or word).lower()
        for phrase, word in re.findall(r'"([^"]+)"|(\S+)', group)
        if not word.startswith("from:")
    ]


def is_picked(text: str) -> bool:
    """Like Gmail: whole words, any case, a quoted phrase in order."""
    return any(
        re.search(rf"\b{re.escape(word)}\b", text.lower())
        for word in query_words(default_gmail_query())
    )


@pytest.mark.parametrize(
    "text",
    [
        "Hemos recibido tu postulación",
        "Gracias por postularte al puesto de Desarrollador Backend",
        "Su candidatura en Velamar",
        "Confirmación de entrevista",
        "Proceso de selección Velamar",
        "Prueba técnica - Lumbre Digital",
        "Hemos decidido continuar con otros candidatos",
        "Compartimos la carta oferta",
    ],
)
def test_default_query_picks_spanish_job_emails(text: str) -> None:
    assert is_picked(text)


@pytest.mark.parametrize(
    "text",
    [
        "8 empleos nuevos para ti: nuevas vacantes en Guadalajara",
        "Oferta especial: curso de Python",
        "Tu solicitud de crédito fue aprobada",
        "Tu pedido va en camino",
    ],
)
def test_default_query_leaves_out_other_spanish_email(text: str) -> None:
    assert not is_picked(text)


# --- gmail_sync -----------------------------------------------------------------------


def test_first_run_looks_back_the_configured_days(db_session: Session) -> None:
    assert fetch_since(db_session, now=NOW, initial_lookback_days=30) == NOW - timedelta(days=30)


def test_fetch_stores_new_messages_oldest_first_with_body_links_and_reply_to(
    db_session: Session,
) -> None:
    service = FakeGmail(
        [
            raw_message("new", received_at=NOW - timedelta(hours=1), message_id="<new@x>"),
            raw_message("old", received_at=NOW - timedelta(hours=5), message_id="<old@x>"),
        ]
    )

    result = fetch_gmail(
        db_session,
        service,
        user_id=default_user(db_session).id,
        now=NOW,
        query="",
        initial_lookback_days=30,
        max_messages=50,
    )

    assert (result.fetched, result.duplicates) == (2, 0)
    assert service.fetched == ["old", "new"]
    email = db_session.scalars(select(Email).where(Email.message_id == "<new@x>")).one()
    assert email.body_text == "Thanks for applying."
    assert email.snippet == "Thanks for applying."
    assert email.links == ["https://nimbus.example/jobs/7"]
    assert email.reply_to == "Sam Recruiter <sam@nimbus.example>"
    assert email.processed_at is None  # email_sync does the rest


def test_second_run_continues_from_newest_email_and_skips_duplicates(
    db_session: Session,
) -> None:
    service = FakeGmail([raw_message("a", message_id="<a@x>")])
    kwargs: dict[str, Any] = {
        "now": NOW,
        "query": "",
        "initial_lookback_days": 30,
        "max_messages": 50,
    }
    fetch_gmail(db_session, service, user_id=default_user(db_session).id, **kwargs)

    again = fetch_gmail(db_session, service, user_id=default_user(db_session).id, **kwargs)

    assert (again.fetched, again.duplicates) == (0, 1)
    newest = NOW - timedelta(hours=1)
    assert service.queries[-1] == f"after:{int((newest - OVERLAP).timestamp())}"


def test_cap_takes_the_oldest_and_the_next_run_continues_forward(db_session: Session) -> None:
    # Gmail order: newest first. g0 is 1 hour old, g4 is 5 days old.
    stored = [
        raw_message(f"g{i}", received_at=NOW - timedelta(days=i, hours=1), message_id=f"<g{i}@x>")
        for i in range(5)
    ]
    service = FakeGmail(stored)
    kwargs: dict[str, Any] = {"now": NOW, "query": "", "initial_lookback_days": 30}

    first = fetch_gmail(
        db_session, service, user_id=default_user(db_session).id, max_messages=2, **kwargs
    )

    assert first.fetched == 2
    assert service.fetched == ["g4", "g3"]  # the two oldest, oldest first

    # The fake ignores `after:`, so the second run sees all five again: the two stored
    # ones are duplicates and the cap takes the next two.
    second = fetch_gmail(
        db_session, service, user_id=default_user(db_session).id, max_messages=4, **kwargs
    )
    assert (second.fetched, second.duplicates) == (2, 2)
    assert service.fetched[2:] == ["g4", "g3", "g2", "g1"]


def test_a_batch_of_only_skipped_alerts_still_moves_the_cursor(db_session: Session) -> None:
    alert_time = NOW - timedelta(hours=3)
    service = FakeGmail(
        [
            raw_message(
                "alert",
                received_at=alert_time,
                message_id="<alert@x>",
                sender="LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>",
            )
        ]
    )

    result = fetch_gmail(
        db_session,
        service,
        user_id=default_user(db_session).id,
        now=NOW,
        query="",
        initial_lookback_days=30,
        max_messages=50,
    )

    assert (result.fetched, result.duplicates) == (0, 1)
    assert db_session.scalars(select(Email)).all() == []
    assert fetch_since(db_session, now=NOW, initial_lookback_days=30) == alert_time - OVERLAP


def test_large_body_without_inline_data_falls_back_to_gmails_snippet() -> None:
    raw = raw_message("big")
    raw["snippet"] = "Congratulations &amp; welcome"
    raw["payload"]["parts"] = [
        {"mimeType": "text/html", "body": {"attachmentId": "ANGjdJ8", "size": 90000}}
    ]

    message = parse_message(raw)

    assert message.text == "Congratulations & welcome"


# --- Calendar invites ---


def test_invites_are_read_inline_and_fetched_when_gmail_left_them_out() -> None:
    raw = raw_message("g1")
    raw["payload"]["parts"] += [
        {"mimeType": "text/calendar", "body": {"data": _b64("INLINE")}},
        {
            "mimeType": "application/ics",
            "filename": "invite.ics",
            "body": {"attachmentId": "a1", "size": 900},
        },
        {
            "mimeType": "application/ics",
            "filename": "huge.ics",
            "body": {"attachmentId": "a2", "size": 9_000_000},
        },
        {
            "mimeType": "application/pdf",
            "filename": "offer.pdf",
            "body": {"attachmentId": "a3", "size": 900},
        },
    ]
    asked: list[str] = []

    class Attachments:
        def get(self, **kwargs: Any) -> _Call:
            asked.append(kwargs["id"])
            return _Call({"data": _b64("FETCHED")})

    class WithAttachments(FakeGmail):
        def attachments(self) -> Attachments:
            return Attachments()

    message = get_message(WithAttachments([raw]), "g1")
    assert message.invites == ("INLINE", "FETCHED")
    assert asked == ["a1"]

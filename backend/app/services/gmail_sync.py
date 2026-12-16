"""Fetch new job emails from Gmail (read-only) and store them like forwarded ones.

One pass:
    1. Work out `since`: the newest stored email's received_at minus OVERLAP, or, on the
       very first run, settings.gmail_initial_lookback_days ago. The overlap re-asks for a
       little window so an email that arrived while the last pass ran is not missed; the
       Message-ID check makes the re-asked ones free duplicates.
    2. Ask Gmail for messages after `since` that match settings.gmail_query (by default
       DEFAULT_GMAIL_QUERY: ATS senders and job-email wording). The filter matters: every
       stored email is sent to the AI and, if unmatched, lands in the review queue, so
       newsletters and receipts must not come in.
    3. Fetch each one in full and store it through email_intake.store_inbound_email, which
       skips Message-IDs already stored. Commits per email (that function commits).

Matching, classifying and status changes are not done here: email_sync does those on
whatever is stored, the same way for both intakes.
"""

import logging
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.integrations.gmail_client import GmailMessage, build_query, get_message, list_message_ids
from app.integrations.matching import ATS_DOMAINS
from app.models import Email
from app.schemas.email import InboundEmail
from app.services.email_intake import store_inbound_email

logger = logging.getLogger(__name__)

OVERLAP = timedelta(days=1)

# Words that job emails use and most other email does not. Gmail matches them in the
# subject or body; quoted phrases match as a phrase.
_JOB_WORDS = (
    '"your application"',
    '"thank you for applying"',
    '"thanks for applying"',
    '"application received"',
    '"next steps"',
    "interview",
    '"online assessment"',
    '"coding challenge"',
    "hackerrank",
    "codesignal",
    '"take-home"',
    "offer",
    "recruiter",
    "recruiting",
    "candidate",
)


def default_gmail_query() -> str:
    """Emails from an ATS or job board, or using job-application wording.

    `{a b c}` is Gmail's OR. -category:promotions drops job-board ads ("10 new jobs for you"),
    which use the same words but are not about an application.
    """
    senders = " ".join(f"from:{domain}" for domain in sorted(ATS_DOMAINS))
    words = " ".join(_JOB_WORDS)
    return f"{{{senders} {words}}} -category:promotions -in:chats"


@dataclass
class GmailFetchResult:
    fetched: int = 0
    duplicates: int = 0


def fetch_since(db: Session, *, now: datetime, initial_lookback_days: int) -> datetime:
    newest: datetime | None = db.scalar(select(func.max(Email.received_at)))
    if newest is None:
        return now - timedelta(days=initial_lookback_days)
    return newest - OVERLAP


def _to_inbound(message: GmailMessage) -> InboundEmail:
    """Same shape the forwarding receiver sends, cut to the column limits."""
    return InboundEmail(
        message_id=message.message_id[:255],
        sender=(message.sender or "(no sender)")[:500],
        subject=message.subject[:1000],
        received_at=message.received_at,
        text=message.text,
        html=message.html,
        reply_to=message.reply_to[:500] if message.reply_to else None,
    )


def fetch_gmail(
    db: Session,
    service: Any,
    *,
    now: datetime,
    query: str,
    initial_lookback_days: int,
    max_messages: int,
) -> GmailFetchResult:
    """One fetch pass (see the module docstring). Gmail API errors propagate to the caller."""
    result = GmailFetchResult()
    since = fetch_since(db, now=now, initial_lookback_days=initial_lookback_days)
    ids = list_message_ids(service, build_query(since, query), limit=max_messages)
    if len(ids) == max_messages:
        logger.warning("Gmail fetch hit the %d-message cap; the rest come next run", max_messages)
    # Oldest first, so if a pass dies halfway, `since` (newest stored) never skips past
    # emails that were not stored yet.
    for gmail_id in reversed(ids):
        email = store_inbound_email(db, _to_inbound(get_message(service, gmail_id)))
        if email is None:
            result.duplicates += 1
        else:
            result.fetched += 1
    logger.info("Gmail fetch: %d new, %d already stored", result.fetched, result.duplicates)
    return result

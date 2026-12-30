"""Fetch new job emails from Gmail (read-only) and store them like forwarded ones.

One pass:
    1. Work out `since`: the "gmail" SyncCheckpoint (the newest Gmail message already
       handed to intake, stored or skipped) minus OVERLAP, or, on the very first run,
       settings.gmail_initial_lookback_days ago. The overlap re-asks for a little window so
       an email that arrived while the last pass ran is not missed; the Message-ID check
       makes the re-asked ones free duplicates.
    2. Ask Gmail for messages after `since` that match settings.gmail_query (by default
       DEFAULT_GMAIL_QUERY: ATS senders and job-email wording). The filter matters: every
       stored email is sent to the AI and, if unmatched, lands in the review queue, so
       newsletters and receipts must not come in.
    3. Fetch each one in full, oldest first, and store it through
       email_intake.store_inbound_email, which skips Message-IDs already stored. Commits
       per email (that function commits).

The cap (settings.gmail_max_messages_per_sync) takes the OLDEST matching messages, not
the newest. Gmail lists newest first, so the pass lists every matching id (cheap: one call
per 100 ids) and fetches from the old end. The next pass continues after the newest one
stored, so a big first backlog drains over a few runs instead of its older half being
skipped forever.

The Gmail account is the server owner's (one OAuth login per install), so `user_id` is the
owner's account; per-user inboxes come with forwarding (6.8e).

Matching, classifying and status changes are not done here: email_sync does those on
whatever is stored, the same way for both intakes.
"""

import logging
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.orm import Session

from app.integrations.gmail_client import GmailMessage, build_query, get_message, list_message_ids
from app.integrations.matching import ATS_DOMAINS
from app.models import SyncCheckpoint
from app.schemas.email import InboundEmail
from app.services.email_intake import store_inbound_email

logger = logging.getLogger(__name__)

# Re-ask for a short window so a message that arrived during the last pass isn't missed.
# Short on purpose: every re-asked message costs a full messages.get before it's skipped.
OVERLAP = timedelta(minutes=10)
CHECKPOINT = "gmail"

# Upper bound on ids listed per pass. Listing is cheap; this only guards against a query
# so broad it matches the whole mailbox.
MAX_LISTED_IDS = 5000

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
    '"job offer"',
    '"offer letter"',
    '"pleased to offer"',
    '"offer of employment"',
    "recruiter",
    "recruiting",
    "candidate",
    # Spanish. "tu solicitud" and "vacantes" are left out on purpose: banks and shops write
    # the first, job alerts the second.
    "entrevista",
    "postulación",
    "postularte",
    "postularse",
    "candidatura",
    '"proceso de selección"',
    '"prueba técnica"',
    '"pruebas psicométricas"',
    '"reto de programación"',
    '"otros candidatos"',
    '"para el puesto"',
    '"carta oferta"',
    '"oferta de trabajo"',
    '"oferta laboral"',
    '"recursos humanos"',
    "reclutador",
    "reclutadora",
    "reclutamiento",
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
    # Already stored, or dropped at intake as a job alert / newsletter.
    duplicates: int = 0


def fetch_since(db: Session, *, now: datetime, initial_lookback_days: int) -> datetime:
    checkpoint = db.get(SyncCheckpoint, CHECKPOINT)
    if checkpoint is None:
        return now - timedelta(days=initial_lookback_days)
    return checkpoint.position - OVERLAP


def _advance_checkpoint(db: Session, position: datetime) -> None:
    """Move the checkpoint forward to `position` (never back) and commit."""
    checkpoint = db.get(SyncCheckpoint, CHECKPOINT)
    if checkpoint is None:
        db.add(SyncCheckpoint(name=CHECKPOINT, position=position))
    elif position > checkpoint.position:
        checkpoint.position = position
    db.commit()


def _to_inbound(message: GmailMessage) -> InboundEmail:
    """Same shape the forwarding receiver sends, cut to the column limits."""
    return InboundEmail(
        message_id=message.message_id[:255],
        sender=(message.sender or "(no sender)")[:500],
        subject=message.subject[:1000],
        received_at=message.received_at,
        text=message.text,
        html=message.html,
        invites=list(message.invites),
        reply_to=message.reply_to[:500] if message.reply_to else None,
    )


def fetch_gmail(
    db: Session,
    service: Any,
    *,
    user_id: int,
    now: datetime,
    query: str,
    initial_lookback_days: int,
    max_messages: int,
) -> GmailFetchResult:
    """One fetch pass (see the module docstring). Gmail API errors propagate to the caller."""
    result = GmailFetchResult()
    since = fetch_since(db, now=now, initial_lookback_days=initial_lookback_days)
    ids = list_message_ids(service, build_query(since, query), limit=MAX_LISTED_IDS)
    # Oldest first: the cap keeps the old end, and if a pass dies halfway, `since` (the
    # newest stored) never jumps past emails that were not stored yet.
    batch = list(reversed(ids))[:max_messages]
    if len(ids) > max_messages:
        logger.info(
            "Gmail fetch: %d more matching emails wait for the next runs", len(ids) - len(batch)
        )
    for gmail_id in batch:
        message = get_message(service, gmail_id)
        email = store_inbound_email(db, _to_inbound(message), user_id)
        if email is None:
            result.duplicates += 1
        else:
            result.fetched += 1
        # After the store: if it raises, the checkpoint stays put and the next pass retries.
        _advance_checkpoint(db, message.received_at)
    logger.info("Gmail fetch: %d new, %d already stored", result.fetched, result.duplicates)
    return result

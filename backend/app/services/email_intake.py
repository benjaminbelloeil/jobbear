"""Store emails that arrive through forwarding (POST /emails/inbound).

Each email is stored exactly once per user, keyed on its own Message-ID header. Classification and
matching to an application happen later (4.2 and 4.4); this step only saves the row.

The Gmail sync (services/gmail_sync.py) stores through the same function, so an email that
arrives both ways (forwarded and fetched) is still stored once.

What is kept: the full plain-text body, the links in it (email_parsing), Reply-To, and a
SNIPPET_LENGTH snippet for the classifier.

Forwards are unwrapped first (email_parsing.unwrap_forward): the stored sender, subject,
Reply-To and body are the original email's, because the forwarder's own address says
nothing about which company wrote. Then emails from IGNORED_SENDERS (job alerts,
newsletters) are dropped without being stored.
"""

import logging
import re

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.integrations.email_parsing import body_text, extract_links, unwrap_forward
from app.integrations.matching import is_ignored_sender
from app.models.email import Email
from app.schemas.email import InboundEmail
from app.services.user_settings import is_blocked_sender

logger = logging.getLogger(__name__)

SNIPPET_LENGTH = 500
_WHITESPACE = re.compile(r"\s+")


# A link written out in the text, bare or in brackets: "[https://cdn.example/logo.png]".
# HTML emails turned into text often start with a few of these (logos, tracking images).
_LINK_TEXT = re.compile(r"\[?\s*https?://\S+?\s*\]|https?://\S+")


def make_snippet(text: str, length: int = SNIPPET_LENGTH) -> str | None:
    """First `length` characters of the body, without links, whitespace collapsed.

    The snippet is what the inbox shows and the classifier reads, so links are dropped:
    they carry no meaning there and push the actual words out of the 500 characters.
    The full body and the links themselves are kept separately (body_text, links).
    """
    collapsed = _WHITESPACE.sub(" ", _LINK_TEXT.sub(" ", text)).strip()
    return collapsed[:length] or None


def _exists(db: Session, user_id: int, message_id: str) -> bool:
    stmt = select(Email.id).where(Email.user_id == user_id, Email.message_id == message_id)
    return db.scalar(stmt) is not None


def store_inbound_email(db: Session, payload: InboundEmail, user_id: int) -> Email | None:
    """Insert the email and return it, or return None if this Message-ID is already stored
    or the (unwrapped) sender is an ignored job-alert sender.

    The existence check is only a fast path. Two identical requests can both pass it, so the
    unique constraint on `emails.message_id` is what really guarantees one row: the second
    insert raises IntegrityError and is treated as a duplicate.
    """
    if _exists(db, user_id, payload.message_id):
        logger.info("Inbound email already stored: %s", payload.message_id)
        return None

    body = body_text(payload.text, payload.html)
    sender, subject, reply_to = payload.sender, payload.subject, payload.reply_to
    forwarded = unwrap_forward(body, payload.subject)
    if forwarded is not None:
        sender, reply_to, body = forwarded.sender, forwarded.reply_to, forwarded.body
        subject = forwarded.subject or subject

    if is_ignored_sender(sender):
        logger.info("Inbound email %s skipped: job alert or newsletter", payload.message_id)
        return None

    if is_blocked_sender(db, user_id, sender):
        logger.info("Inbound email %s skipped: sender blocked by the user", payload.message_id)
        return None

    email = Email(
        user_id=user_id,
        message_id=payload.message_id,
        sender=sender[:500],
        subject=subject[:1000],
        reply_to=reply_to[:500] if reply_to else None,
        received_at=payload.received_at,
        snippet=make_snippet(body),
        body_text=body or None,
        links=extract_links(payload.text, payload.html),
    )
    db.add(email)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if _exists(db, user_id, payload.message_id):
            logger.info("Inbound email stored by a concurrent request: %s", payload.message_id)
            return None
        raise  # some other constraint failed; that is a real bug, not a duplicate
    db.refresh(email)
    # Never log the body: it is personal data. The Message-ID is enough to trace a row.
    logger.info("Stored inbound email %s as id %s", payload.message_id, email.id)
    return email

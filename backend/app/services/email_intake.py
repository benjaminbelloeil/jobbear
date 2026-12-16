"""Store emails that arrive through forwarding (POST /emails/inbound).

Each email is stored exactly once, keyed on its own Message-ID header. Classification and
matching to an application happen later (4.2 and 4.4); this step only saves the row.

The Gmail sync (services/gmail_sync.py) stores through the same function, so an email that
arrives both ways (forwarded and fetched) is still stored once.

What is kept: the full plain-text body, the links in it (email_parsing), Reply-To, and a
SNIPPET_LENGTH snippet for the classifier.
"""

import logging
import re

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.integrations.email_parsing import body_text, extract_links
from app.models.email import Email
from app.schemas.email import InboundEmail

logger = logging.getLogger(__name__)

SNIPPET_LENGTH = 500
_WHITESPACE = re.compile(r"\s+")


def make_snippet(text: str, length: int = SNIPPET_LENGTH) -> str | None:
    """First `length` characters of the body with runs of whitespace collapsed to one space."""
    collapsed = _WHITESPACE.sub(" ", text).strip()
    return collapsed[:length] or None


def _exists(db: Session, message_id: str) -> bool:
    return db.scalar(select(Email.id).where(Email.message_id == message_id)) is not None


def store_inbound_email(db: Session, payload: InboundEmail) -> Email | None:
    """Insert the email and return it, or return None if this Message-ID is already stored.

    The existence check is only a fast path. Two identical requests can both pass it, so the
    unique constraint on `emails.message_id` is what really guarantees one row: the second
    insert raises IntegrityError and is treated as a duplicate.
    """
    if _exists(db, payload.message_id):
        logger.info("Inbound email already stored: %s", payload.message_id)
        return None

    body = body_text(payload.text, payload.html)
    email = Email(
        message_id=payload.message_id,
        sender=payload.sender,
        subject=payload.subject,
        reply_to=payload.reply_to or None,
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
        if _exists(db, payload.message_id):
            logger.info("Inbound email stored by a concurrent request: %s", payload.message_id)
            return None
        raise  # some other constraint failed; that is a real bug, not a duplicate
    db.refresh(email)
    # Never log the body: it is personal data. The Message-ID is enough to trace a row.
    logger.info("Stored inbound email %s as id %s", payload.message_id, email.id)
    return email

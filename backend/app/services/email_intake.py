"""Store emails that arrive through forwarding (POST /emails/inbound).

Each email is stored exactly once per user, keyed on its own Message-ID header. Classification and
matching to an application happen later (4.2 and 4.4); this step only saves the row.

The Gmail sync (services/gmail_sync.py) stores through the same function, so an email that
arrives both ways (forwarded and fetched) is still stored once.

What is kept: the full plain-text body, the links in it (email_parsing), what its calendar
invites say (invites; the files themselves are dropped), Reply-To, and a
SNIPPET_LENGTH snippet (what the inbox previews).

Forwards are unwrapped first (email_parsing.unwrap_forward): the stored sender, subject,
Reply-To, body and date are the original email's, because the forwarder's own address says
nothing about which company wrote, nor today's date about when. Then emails from
IGNORED_SENDERS (job alerts, newsletters) are dropped without being stored.
"""

import logging
import re
from datetime import UTC, timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.integrations.email_parsing import MAX_LINKS, body_text, extract_links, unwrap_forward
from app.integrations.invites import MAX_EVENTS_PER_FILE, Invite, read_invite_file
from app.integrations.matching import is_ignored_sender
from app.models.email import Email
from app.schemas.email import InboundEmail
from app.services.user_settings import is_blocked_sender, user_zone

logger = logging.getLogger(__name__)

SNIPPET_LENGTH = 500
# The most text the AI gets of one email: far above any real one, but a limit on the cost.
MAX_AI_TEXT = 20_000
# A forwarded email older than this has a misread date, not a two-year-old application.
MAX_FORWARD_AGE = timedelta(days=730)
_WHITESPACE = re.compile(r"\s+")


# A link written out in the text, bare or in brackets: "[https://cdn.example/logo.png]".
# HTML emails turned into text often start with a few of these (logos, tracking images).
# Each part can only end in one place, so any text is read once, however long.
_CLOSED_LINK = r"https?://\S[^\s\]]*\s*\]"
_LINK_TEXT = re.compile(rf"\[\s*{_CLOSED_LINK}|{_CLOSED_LINK}|https?://\S+")


def make_snippet(text: str, length: int = SNIPPET_LENGTH) -> str | None:
    """First `length` characters of the body, without links, whitespace collapsed.

    Links are dropped: they carry no meaning in a preview or to the classifier, and push
    the actual words out of the limit.
    The full body and the links themselves are kept separately (body_text, links).
    """
    collapsed = _WHITESPACE.sub(" ", _LINK_TEXT.sub(" ", text)).strip()
    return collapsed[:length] or None


def ai_text(email: Email, *, full: bool) -> str:
    """What the AI reads besides the subject: the whole email if `full`, else the snippet.

    `full` is settings.ai_reads_full_email. It is a switch because the privacy pages say which
    of the two happens. Old emails stored without a body only have the snippet.
    """
    whole = make_snippet(email.body_text, MAX_AI_TEXT) if full and email.body_text else None
    return whole or email.snippet or ""


def read_invites(files: list[str]) -> list[Invite]:
    """The events in an email's invite files. Google sends the same one twice: kept once."""
    invites: list[Invite] = []
    for invite in (invite for file in files for invite in read_invite_file(file)):
        if invite not in invites:
            invites.append(invite)
    return invites[:MAX_EVENTS_PER_FILE]


def _forwarded_from(message_id: str) -> str | None:
    """The mailbox that made this forward, by the ID it gave it."""
    domain = message_id.strip().rstrip(">").rpartition("@")[2].lower()
    if domain.endswith(".outlook.com"):
        return "outlook"
    return "gmail" if domain == "mail.gmail.com" else None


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
    received_at = payload.received_at
    forwarded = unwrap_forward(body, payload.subject)
    if forwarded is not None:
        sender, reply_to, body = forwarded.sender, forwarded.reply_to, forwarded.body
        subject = forwarded.subject or subject
        sent_at = forwarded.sent_at
        if sent_at:  # written as the user's mail program shows it: in their own time zone
            sent_at = sent_at.replace(tzinfo=user_zone(db, user_id)).astimezone(UTC)
        if sent_at and received_at - MAX_FORWARD_AGE < sent_at < received_at:
            received_at = sent_at

    if is_ignored_sender(sender):
        logger.info("Inbound email %s skipped: job alert or newsletter", payload.message_id)
        return None

    if is_blocked_sender(db, user_id, sender):
        logger.info("Inbound email %s skipped: sender blocked by the user", payload.message_id)
        return None

    invites = read_invites(payload.invites)
    # The invite's first: a newsletter-style email must not push the call past MAX_LINKS.
    links = [link for invite in invites for link in invite.links]
    links += extract_links(payload.text, payload.html)
    email = Email(
        user_id=user_id,
        message_id=payload.message_id,
        forwarded_from=_forwarded_from(payload.message_id) if forwarded else None,
        sender=sender[:500],
        subject=subject[:1000],
        reply_to=reply_to[:500] if reply_to else None,
        received_at=received_at,
        snippet=make_snippet(body),
        body_text=body or None,
        links=list(dict.fromkeys(links))[:MAX_LINKS],
        invites=[invite.model_dump(mode="json") for invite in invites],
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

"""Per-user forwarding addresses (6.8e).

Hosted users can't connect Gmail directly (that needs Google's paid security review), so their
job email arrives by forwarding. Each user gets a private address,
`u-<token>@<INBOUND_EMAIL_DOMAIN>`. Cloudflare Email Routing hands every email for that domain
to the Email Worker (infra/email-worker), which posts it to /emails/inbound with the address it
was sent to; `user_for_recipient` turns that address back into the user.

Why an email can never land in the wrong account:
- The only thing that picks the account is the token in the address the email was delivered
  to (the envelope recipient, which the Worker passes). Not the From, not the To header (a
  forwarded email's To still says the user's own Gmail address), not anything in the body.
- Tokens are random and unique (a unique index), so an address belongs to exactly one user,
  and nobody can reach an account by guessing an address.
- An address that matches no user is refused (404), never routed to a default account.

With INBOUND_EMAIL_DOMAIN empty (single-user self-hosting), every forwarded email goes to the
owner, as before 6.8e.

Gmail won't forward to a new address until it is confirmed: it first sends a confirmation email
with a code and a link. `parse_gmail_confirmation` recognises that email so the setup page can
show the code and link, instead of the user digging for it in JobBear's inbox.
"""

import re
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from email.utils import parseaddr

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import Settings
from app.models import Email, User
from app.models.user import INBOUND_TOKEN_LENGTH, new_inbound_token

ADDRESS_PREFIX = "u-"
GMAIL_FORWARDING_SENDER = "forwarding-noreply@google.com"

# Only Google's own confirmation links: anyone can email the address pretending to be Google,
# so a link on another host would let them plant a phishing link in the setup page.
_CONFIRM_LINK = re.compile(r"https://mail(?:-settings)?\.google\.com/mail/vf-[^\s<>\"'\])]+")
# "(#123456789) Gmail Forwarding Confirmation - Receive Mail from you@gmail.com"
_SUBJECT_CODE = re.compile(r"\(#(\d{5,12})\)")
_BODY_CODE = re.compile(r"confirmation code:\s*(\d{5,12})", re.IGNORECASE)


class UnknownRecipientError(Exception):
    """The email was sent to an address that belongs to no user."""


@dataclass(frozen=True)
class GmailConfirmation:
    link: str
    code: str | None


def _bare_address(value: str) -> str:
    """`"Name" <A@B.org>` becomes `a@b.org`."""
    return parseaddr(value)[1].strip().lower()


def inbound_address(user: User, settings: Settings) -> str | None:
    """This user's forwarding address, or None when per-user addresses are off."""
    if not settings.inbound_email_domain:
        return None
    return f"{ADDRESS_PREFIX}{user.inbound_token}@{settings.inbound_email_domain.lower()}"


def user_for_recipient(db: Session, settings: Settings, recipient: str) -> User | None:
    """The user whose address `recipient` is, or None if it is nobody's.

    Case is ignored and a `+tag` is dropped (`u-abc+jobs@…` is `u-abc@…`), because mail
    providers treat addresses that way too.
    """
    local, _, domain = _bare_address(recipient).rpartition("@")
    if not settings.inbound_email_domain or domain != settings.inbound_email_domain.lower():
        return None
    local = local.split("+", 1)[0]
    if not local.startswith(ADDRESS_PREFIX):
        return None
    token = local.removeprefix(ADDRESS_PREFIX)
    if len(token) != INBOUND_TOKEN_LENGTH:
        return None  # cheap refusal: can't be a real token, no query needed
    return db.scalar(select(User).where(User.inbound_token == token))


def resolve_recipient(
    db: Session, settings: Settings, recipient: str | None, owner: Callable[[], User]
) -> User:
    """Which account an inbound email belongs to. Raises UnknownRecipientError.

    Per-user addresses off: always the owner. On: the recipient must be a user's address;
    a missing or unknown recipient is refused, never sent to the owner, because on a shared
    server that would put one person's email in someone else's account.

    `owner` is a function so the owner account is only looked up (or created) when it is used.
    """
    if not settings.inbound_email_domain:
        return owner()
    user = user_for_recipient(db, settings, recipient) if recipient else None
    if user is None:
        raise UnknownRecipientError("No JobBear account has that forwarding address.")
    return user


def parse_gmail_confirmation(sender: str, subject: str, text: str) -> GmailConfirmation | None:
    """The code and link from Gmail's forwarding confirmation email, or None if it isn't one."""
    if _bare_address(sender) != GMAIL_FORWARDING_SENDER:
        return None
    link = _CONFIRM_LINK.search(text)
    if link is None:
        return None
    code = _SUBJECT_CODE.search(subject) or _BODY_CODE.search(text)
    return GmailConfirmation(link=link.group(0), code=code.group(1) if code else None)


def record_confirmation(
    db: Session, user: User, confirmation: GmailConfirmation, now: datetime
) -> None:
    """Keep the latest confirmation; a newer request replaces the older one."""
    user.forwarding_code = confirmation.code
    user.forwarding_link = confirmation.link
    user.forwarding_requested_at = now
    db.commit()


def rotate_address(db: Session, user: User) -> User:
    """Give the user a new address. The old one stops working at once (its token is gone).

    For when an address leaked and spam arrives. The pending confirmation belonged to the old
    address, so it is cleared too.
    """
    user.inbound_token = new_inbound_token()
    user.forwarding_code = None
    user.forwarding_link = None
    user.forwarding_requested_at = None
    db.commit()
    db.refresh(user)
    return user


def last_email_at(db: Session, user_id: int) -> datetime | None:
    """When this user's newest email arrived: the setup page's "it works" signal."""
    return db.scalar(select(func.max(Email.received_at)).where(Email.user_id == user_id))

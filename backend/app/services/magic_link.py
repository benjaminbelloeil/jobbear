"""Magic-link sign-in: email in, one-time link out, click to get a session (JWT).

Flow:
    1. request_link(email): if this address may sign in (see may_sign_in), create a random
       token, store only its SHA-256, and email the link `{APP_URL}/auth/verify?token=...`.
       If it may not (no account, sign-up closed), email a short "there's no account for
       this email" notice instead, with where to get one and no link.
       The answer to the browser is the same either way, so the form can't be used to find
       out who has an account: only the owner of the inbox learns which case it was.
    2. verify(token): atomically mark the token used (only if unused and not expired),
       create the account on first sign-in, and return the User. The router turns it into
       a JWT.

Why a hash: the token is as good as a password for 15 minutes. Storing only its hash means
a leaked database can't be used to sign in.

Why one UPDATE ... RETURNING for verify: two clicks on the same link at once (email apps
pre-fetching links do this) must not both succeed. The database decides in one statement;
a check-then-update in Python would let both through.
"""

import hashlib
import logging
import secrets
from collections.abc import Callable
from datetime import datetime, timedelta

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.config import Settings
from app.integrations.mailer import EmailNotSentError
from app.models import LoginToken, NoAccountNotice, User

logger = logging.getLogger(__name__)

Sender = Callable[[str, str], None]  # (to, link) -> None
NoAccountSender = Callable[[str, str], None]  # (to, signup_url) -> None


class InvalidLinkError(Exception):
    """The link is unknown, already used, or expired. One error for all three on purpose."""


def normalize_email(email: str) -> str:
    return email.strip().lower()


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def owner_email(settings: Settings) -> str:
    return normalize_email(str(settings.admin_email))


def get_or_create_user(db: Session, email: str, source: str | None = None) -> User:
    """The account for `email`, created if missing. Safe if two requests create it at once.

    `source` is written only by the insert, so an account that exists keeps what it has.
    """
    email = normalize_email(email)
    db.execute(
        pg_insert(User)
        .values(email=email, signup_source=source)
        .on_conflict_do_nothing(index_elements=["email"])
    )
    user = db.scalars(select(User).where(User.email == email)).one()
    return user


def get_owner(db: Session, settings: Settings) -> User:
    """The owner's account (ADMIN_EMAIL): where Gmail and forwarded email land for now."""
    return get_or_create_user(db, owner_email(settings))


def signup_url(settings: Settings) -> str:
    """Where someone without an account goes to get one (SIGNUP_URL, else the pricing section)."""
    return settings.signup_url or f"{settings.app_url.rstrip('/')}/#pricing"


def _sent_this_hour(
    db: Session, model: type[LoginToken] | type[NoAccountNotice], email: str, now: datetime
) -> int:
    """How many emails of this kind went to `email` in the last hour (for the rate limit)."""
    count = db.scalar(
        select(func.count())
        .select_from(model)
        .where(model.email == email, model.created_at > now - timedelta(hours=1))
    )
    return count or 0


def _new_address_quota_used_up(db: Session, settings: Settings, email: str, now: datetime) -> bool:
    """Has today's share of emails to people without an account run out?

    The email plan has a daily total. Without this, a script typing made-up addresses would
    use it all up and nobody could sign in. Accounts and the owner are never held back.

    Logged as an error so crash reporting tells the owner: it is either abuse or a good day,
    and a good day means it's time for a bigger email plan.
    """
    limit = settings.new_address_emails_per_day
    if not limit or email == owner_email(settings):
        return False
    accounts = select(User.email)
    if db.scalar(accounts.where(User.email == email)) is not None:
        return False
    since = now - timedelta(days=1)
    sent = 0
    for model in (LoginToken, NoAccountNotice):
        sent += (
            db.scalar(
                select(func.count())
                .select_from(model)
                .where(model.created_at > since, model.email.not_in(accounts))
            )
            or 0
        )
    if sent < limit:
        return False
    logger.error("Emails to new addresses paused: the daily limit of %d is used up", limit)
    return True


def may_sign_in(db: Session, settings: Settings, email: str) -> bool:
    """The owner always; existing accounts always; anyone else only when sign-up is open."""
    if settings.signup_open or email == owner_email(settings):
        return True
    return db.scalar(select(User.id).where(User.email == email)) is not None


def request_link(
    db: Session,
    settings: Settings,
    email: str,
    now: datetime,
    send: Sender,
    send_no_account: NoAccountSender,
    source: str | None = None,
) -> None:
    """Send a sign-in link, or the "no account" notice, unless this address asked too often.

    Never raises for "not allowed" or "too many": the caller answers the same either way.
    A failed send is logged, not raised, for the same reason.
    """
    email = normalize_email(email)
    if _new_address_quota_used_up(db, settings, email, now):
        return
    if not may_sign_in(db, settings, email):
        _notify_no_account(db, settings, email, now, send_no_account)
        return

    if _sent_this_hour(db, LoginToken, email, now) >= settings.magic_link_max_per_hour:
        logger.warning("Sign-in link refused: too many requests for one address this hour")
        return

    token = secrets.token_urlsafe(32)  # 256 bits: unguessable
    db.add(
        LoginToken(
            email=email,
            token_hash=hash_token(token),
            created_at=now,
            expires_at=now + timedelta(minutes=settings.magic_link_minutes),
            signup_source=source,
        )
    )
    db.commit()
    link = f"{settings.app_url.rstrip('/')}/auth/verify?token={token}"
    try:
        send(email, link)
    except EmailNotSentError:
        logger.exception("Sign-in email could not be sent")


def _notify_no_account(
    db: Session, settings: Settings, email: str, now: datetime, send: NoAccountSender
) -> None:
    """Tell an address without an account where to get one, at most so often per hour.

    Same limit as sign-in links: each notice is recorded in no_account_notices, because
    nothing is written to login_tokens on this path (there is no link to count).
    """
    if _sent_this_hour(db, NoAccountNotice, email, now) >= settings.magic_link_max_per_hour:
        logger.warning("No-account notice refused: too many requests for one address this hour")
        return
    db.add(NoAccountNotice(email=email, created_at=now))
    db.commit()
    try:
        send(email, signup_url(settings))
    except EmailNotSentError:
        logger.exception("No-account notice could not be sent")
    else:
        logger.info("No-account notice sent: sign-up is closed for this address")


def verify(db: Session, token: str, now: datetime) -> User:
    """Use the link once and return its account (created on first sign-in)."""
    used = db.execute(
        update(LoginToken)
        .where(
            LoginToken.token_hash == hash_token(token),
            LoginToken.used_at.is_(None),
            LoginToken.expires_at > now,
        )
        .values(used_at=now)
        .returning(LoginToken.email, LoginToken.signup_source)
    ).one_or_none()
    if used is None:
        db.rollback()
        raise InvalidLinkError("This sign-in link is invalid, used or expired.")
    user = get_or_create_user(db, used.email, used.signup_source)
    user.last_login_at = now
    db.commit()
    return user

import secrets
from datetime import datetime

from sqlalchemy import DateTime, Index, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base

# Lowercase letters and digits minus the look-alikes (0/o, 1/l), so an address read aloud or
# retyped still works. 12 characters of 32 = 60 bits: not guessable by trying addresses.
_TOKEN_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789"
INBOUND_TOKEN_LENGTH = 12

SIGNUP_SOURCE_LENGTH = 40


def new_inbound_token() -> str:
    """A fresh random token for a user's private forwarding address (6.8e)."""
    return "".join(secrets.choice(_TOKEN_ALPHABET) for _ in range(INBOUND_TOKEN_LENGTH))


class User(Base):
    """One JobBear account. Signs in by magic link (services.magic_link) or with Google
    (services.google_signin); no password.

    The email is stored lowercase and is unique, so `Alex@x.com` and `alex@x.com` are the
    same account.
    """

    __tablename__ = "users"
    __table_args__ = (
        Index("uq_users_email", "email", unique=True),
        Index("uq_users_inbound_token", "inbound_token", unique=True),
        Index("uq_users_google_sub", "google_sub", unique=True),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(320))
    # Google's permanent id for this person. NULL until they first sign in with Google.
    google_sub: Mapped[str | None] = mapped_column(String(255))
    # What the user wants to be called. NULL until they say.
    name: Mapped[str | None] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The tag of the JobBear link they came from, such as "reddit" (jobbear.org/?from=reddit).
    # Set once, when the account is made. NULL = no tag, or an account from before this.
    signup_source: Mapped[str | None] = mapped_column(String(SIGNUP_SOURCE_LENGTH))

    # The private part of this user's forwarding address, `u-<token>@<INBOUND_EMAIL_DOMAIN>`
    # (services.forwarding). Random, not derived from the id or email: anyone who knows the
    # address can drop mail into this account, so it must not be guessable.
    inbound_token: Mapped[str] = mapped_column(
        String(INBOUND_TOKEN_LENGTH), default=new_inbound_token
    )
    # Gmail sends a confirmation email to a new forwarding address before it forwards
    # anything. Intake catches it and keeps the latest code and link here, so the setup page
    # can show them: the user confirms in one click instead of hunting for the email.
    forwarding_code: Mapped[str | None] = mapped_column(String(32))
    forwarding_link: Mapped[str | None] = mapped_column(String(500))
    forwarding_requested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    # Hosted access (6.8f, services/billing.py). Only read when BILLING_ENABLED is on.
    # The 7 days of email start when the user asks for them, once. Until then
    # trial_started_at is NULL and trial_ends_at is the moment the account was made: a trial
    # of no length, so code that compares dates needs no special case.
    trial_started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    trial_ends_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    # End of the paid passes, all stacked. NULL = never bought one. Only the billing
    # service writes it, and always together with a pass_purchases row.
    pass_ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Set while the pass is paused. The days kept are pass_ends_at - paused_at; resuming
    # moves pass_ends_at later by the time spent paused.
    paused_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class LoginToken(Base):
    """A magic sign-in link that was sent. Only a SHA-256 of the token is stored.

    The token itself exists only in the emailed link: if the database leaks, nobody can sign
    in with what is in it (the same reason passwords are stored hashed). Single use
    (used_at) and short-lived (expires_at).
    """

    __tablename__ = "login_tokens"

    id: Mapped[int] = mapped_column(primary_key=True)
    # The address the link was sent to. Not a user_id: the account is created only once the
    # link is clicked, so typing someone else's email never creates an account for them.
    email: Mapped[str] = mapped_column(String(320), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Becomes User.signup_source if using this link makes an account. Kept with the link
    # because the email is often opened in another browser, which never saw the tag.
    signup_source: Mapped[str | None] = mapped_column(String(SIGNUP_SOURCE_LENGTH))


class NoAccountNotice(Base):
    """A "there's no account for this email" notice that was sent.

    Only there to rate-limit those notices per address, like LoginToken does for links:
    otherwise anyone could type a stranger's address into the sign-in form over and over and
    flood their inbox. A separate table instead of a fake LoginToken, so no row in
    login_tokens is ever a link that can't be used.
    """

    __tablename__ = "no_account_notices"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(320), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

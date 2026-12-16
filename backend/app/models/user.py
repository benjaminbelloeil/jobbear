from datetime import datetime

from sqlalchemy import DateTime, Index, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class User(Base):
    """One JobBear account. Signs in by magic link (services.magic_link); no password.

    The email is stored lowercase and is unique, so `Alex@x.com` and `alex@x.com` are the
    same account.
    """

    __tablename__ = "users"
    __table_args__ = (Index("uq_users_email", "email", unique=True),)

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(320))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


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

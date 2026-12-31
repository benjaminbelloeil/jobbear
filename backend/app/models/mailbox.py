from datetime import datetime
from enum import StrEnum

from sqlalchemy import DateTime, ForeignKey, Index, LargeBinary, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class MailProvider(StrEnum):
    GMAIL = "gmail"
    OUTLOOK = "outlook"
    ICLOUD = "icloud"
    YAHOO = "yahoo"


class MailboxConnection(Base):
    """A mailbox a user sends from. They can connect several, also two of the same provider."""

    __tablename__ = "mailbox_connections"
    __table_args__ = (
        # Connecting the same one again replaces its key. Also serves: user_id = ...
        UniqueConstraint("user_id", "provider", "email", name="uq_mailbox_connections_address"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    provider: Mapped[str] = mapped_column(String(10), server_default=MailProvider.GMAIL)
    email: Mapped[str] = mapped_column(String(320))
    # Google's or Microsoft's refresh token, or the app password for iCloud and Yahoo. Encrypted
    # with MAILBOX_ENCRYPTION_KEY (services.mailbox). That key isn't in the database, so a leaked
    # backup can't open anyone's mailbox.
    refresh_token: Mapped[bytes] = mapped_column(LargeBinary)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SendState(StrEnum):
    SENDING = "SENDING"
    SENT = "SENT"
    FAILED = "FAILED"  # surely not sent
    UNKNOWN = "UNKNOWN"  # the provider's answer never came


class SentEmail(Base):
    """One email the user confirmed, saved before it is sent.

    The row is what stops a second copy: the page gives each confirmed email its own
    request_key, and a key is only ever sent once. Without the text: that is in their mailbox.
    It outlives its application, or deleting one would give the daily limit back.
    """

    __tablename__ = "sent_emails"
    __table_args__ = (
        UniqueConstraint("user_id", "request_key", name="uq_sent_emails_user_key"),
        # serves: the daily limit (user_id = ..., created_at after ...)
        Index("ix_sent_emails_user_created", "user_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    application_id: Mapped[int | None] = mapped_column(
        ForeignKey("applications.id", ondelete="SET NULL"), index=True
    )
    request_key: Mapped[str] = mapped_column(String(64))
    # Of the whole message, to notice an edited one under the same key.
    fingerprint: Mapped[str] = mapped_column(String(64))
    to_address: Mapped[str] = mapped_column(String(320))
    subject: Mapped[str] = mapped_column(String(300))
    # When the user had last written before this one, to go back to if they remove it.
    followed_up_before: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    state: Mapped[str] = mapped_column(String(10), default=SendState.SENDING)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

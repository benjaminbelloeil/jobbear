from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import DateTime, Enum, ForeignKey, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models.enums import EmailClassification

if TYPE_CHECKING:
    from app.models.application import Application


class Email(Base):
    __tablename__ = "emails"
    __table_args__ = (UniqueConstraint("user_id", "message_id", name="uq_emails_user_message"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    # Whose inbox this email belongs to (6.8d). Matching only looks at this user's companies.
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    # Nullable: emails that could not be matched stay unlinked for manual review.
    application_id: Mapped[int | None] = mapped_column(
        ForeignKey("applications.id", ondelete="SET NULL"),
        # serves: the inbox looking up an application's emails
        index=True,
    )
    # Unique per user: the same email forwarded by two users is two rows, one each.
    message_id: Mapped[str] = mapped_column(String(255))
    # 'outlook' or 'gmail': the user's own mailbox, if this came as a forward from there. Then
    # message_id is the forward's, and only that mailbox knows it.
    forwarded_from: Mapped[str | None] = mapped_column(String(10))
    sender: Mapped[str] = mapped_column(String(500))
    subject: Mapped[str] = mapped_column(String(1000))
    # Where replies go. ATS emails often send from no-reply@greenhouse.io but reply to the
    # recruiter's own address, whose domain is the company's: a better match than the sender.
    reply_to: Mapped[str | None] = mapped_column(String(500))
    # First SNIPPET_LENGTH characters of the body: what the inbox previews.
    snippet: Mapped[str | None] = mapped_column(Text)
    # The whole body as plain text (HTML-only emails are converted), for extracting details
    # (company, role, interview time) beyond what the snippet holds. Personal data: never log.
    body_text: Mapped[str | None] = mapped_column(Text)
    # Every http(s) link in the email, in order, without duplicates or obvious noise
    # (unsubscribe, images). Job-posting and candidate-portal links lead to the posting.
    links: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list, server_default=text("'{}'"))
    # What its calendar invites say (integrations.invites.Invite, as JSON). The files are dropped.
    invites: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB, default=list, server_default=text("'[]'")
    )
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    classification: Mapped[EmailClassification | None] = mapped_column(
        Enum(EmailClassification, name="email_classification")
    )
    confidence: Mapped[float | None]
    # What the AI read in the email. They fill in a new application, by itself or from the Inbox.
    company_guess: Mapped[str | None] = mapped_column(String(200))
    position_guess: Mapped[str | None] = mapped_column(String(300))
    location_guess: Mapped[str | None] = mapped_column(String(200))
    processed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    application: Mapped["Application | None"] = relationship(back_populates="emails")

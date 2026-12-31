from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import DateTime, ForeignKey, Index, String, false, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base

if TYPE_CHECKING:
    from app.models.application import Application


class Company(Base):
    __tablename__ = "companies"

    id: Mapped[int] = mapped_column(primary_key=True)
    # Whose company this is. Every query filters on it (6.8d): two users can each have a
    # "Stripe", and neither ever sees the other's.
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    # Used to match incoming emails by sender domain, e.g. "stripe.com".
    domain: Mapped[str | None] = mapped_column(String(255))
    website: Mapped[str | None] = mapped_column(String(500))
    location: Mapped[str | None] = mapped_column(String(200))
    # Where to write to them, when no email of theirs says: found on their website, or typed by the
    # user (then contact_page is NULL).
    contact_email: Mapped[str | None] = mapped_column(String(320))
    contact_page: Mapped[str | None] = mapped_column(String(1000))
    # The user looked and there is no address, so JobBear doesn't remind them to follow up.
    no_contact_email: Mapped[bool] = mapped_column(default=False, server_default=false())
    # Not used anymore: when JobBear last searched their website. Dropping a column breaks the old
    # server while a deploy is replacing it, so that waits for a later release.
    contact_searched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    # A name is unique per user, case-insensitively.
    __table_args__ = (
        Index("uq_companies_user_name_lower", user_id, func.lower(name), unique=True),
    )

    applications: Mapped[list["Application"]] = relationship(back_populates="company")

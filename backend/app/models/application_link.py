from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class ApplicationLink(Base):
    """A link the user keeps with an application: a portfolio, a take-home test, a contact.

    Links from emails and the job posting are not stored here; services.application_links puts
    them all in one list. Whose link it is follows from the application.
    """

    __tablename__ = "application_links"

    id: Mapped[int] = mapped_column(primary_key=True)
    application_id: Mapped[int] = mapped_column(ForeignKey("applications.id", ondelete="CASCADE"))
    url: Mapped[str] = mapped_column(String(1000))
    label: Mapped[str | None] = mapped_column(String(120))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # Adding a link twice keeps one. Also serves the lookup by application_id.
    __table_args__ = (UniqueConstraint("application_id", "url"),)

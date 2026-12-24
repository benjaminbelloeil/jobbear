from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    ColumnElement,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Text,
    and_,
    exists,
    func,
)
from sqlalchemy.orm import Mapped, aliased, mapped_column, relationship

from app.db import Base
from app.models.enums import ApplicationStatus, EventSource

if TYPE_CHECKING:
    from app.models.application import Application


class StatusEvent(Base):
    __tablename__ = "status_events"

    id: Mapped[int] = mapped_column(primary_key=True)
    application_id: Mapped[int] = mapped_column(ForeignKey("applications.id", ondelete="CASCADE"))
    email_id: Mapped[int | None] = mapped_column(ForeignKey("emails.id", ondelete="SET NULL"))
    # Nullable: the very first event (creation) has no previous status.
    from_status: Mapped[ApplicationStatus | None] = mapped_column(
        Enum(ApplicationStatus, name="application_status")
    )
    to_status: Mapped[ApplicationStatus] = mapped_column(
        Enum(ApplicationStatus, name="application_status")
    )
    source: Mapped[EventSource] = mapped_column(
        Enum(EventSource, name="event_source"),
    )
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    note: Mapped[str | None] = mapped_column(Text)
    # Set on an undo: the change it takes back (services.status_undo). Unique, so the database
    # itself refuses to undo a change twice; its index also serves "was this one undone?".
    undoes_id: Mapped[int | None] = mapped_column(
        ForeignKey("status_events.id", ondelete="CASCADE"), unique=True
    )
    # serves: history endpoint (filter by application, rows come back already sorted by
    # occurred_at then id) and counting an application's events (uses the first column only).
    __table_args__ = (
        Index("ix_status_events_application_occurred", application_id, occurred_at, id),
    )
    application: Mapped["Application"] = relationship(back_populates="status_events")

    @classmethod
    def stands(cls) -> ColumnElement[bool]:
        """SQL condition: this change counts. It is neither undone nor an undo itself.

        Application.standing_events is the same rule for rows that are already loaded.
        """
        undo = aliased(cls)
        undone = exists().where(undo.undoes_id == cls.id).correlate(cls)
        return and_(cls.undoes_id.is_(None), ~undone)

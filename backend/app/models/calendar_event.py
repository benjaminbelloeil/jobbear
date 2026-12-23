from datetime import date, datetime, time
from typing import TYPE_CHECKING

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    String,
    Text,
    Time,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models.enums import CalendarEventKind, CalendarEventState, DateDoubt

if TYPE_CHECKING:
    from app.models.email import Email


class CalendarEvent(Base):
    """An interview or a deadline found in an email (services.calendar).

    It has no application_id: it belongs to its email, so moving the email to another
    application in the Inbox moves the event too, and the two can't disagree.

    Follow-ups are not here. They follow from the application's last activity, so they are
    worked out when the calendar is read and can't go stale.
    """

    __tablename__ = "calendar_events"
    __table_args__ = (
        CheckConstraint("ends_at > starts_at", name="ck_calendar_event_ends_after_start"),
        # Exact or as written, never both: with both, which one is true?
        CheckConstraint(
            "starts_at IS NULL OR local_time IS NULL", name="ck_calendar_event_one_time"
        ),
        # serves: finding the event a reschedule or cancellation is about. Unique, so two
        # emails with the same invite are one event; a proposed change (replaces_id) is a
        # second row with the same UID on purpose.
        Index(
            "uq_calendar_events_user_uid",
            "user_id",
            "ics_uid",
            unique=True,
            postgresql_where=text("replaces_id IS NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    email_id: Mapped[int] = mapped_column(ForeignKey("emails.id", ondelete="CASCADE"), index=True)
    kind: Mapped[CalendarEventKind] = mapped_column(
        Enum(CalendarEventKind, name="calendar_event_kind")
    )
    state: Mapped[CalendarEventState] = mapped_column(
        Enum(CalendarEventState, name="calendar_event_state")
    )
    doubt: Mapped[DateDoubt | None] = mapped_column(Enum(DateDoubt, name="date_doubt"))
    # The invite's own title. NULL when the date came from the text: the page names the kind.
    title: Mapped[str | None] = mapped_column(String(300))
    # The day as the email wrote it. With no time at all, this is the whole answer.
    day: Mapped[date] = mapped_column(Date)
    starts_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # "2 PM" with no usable time zone: kept as written until the user says which zone.
    local_time: Mapped[time | None] = mapped_column(Time)
    # The words the date was read from, so the user can check it.
    quote: Mapped[str | None] = mapped_column(Text)
    # The invite's own id: a reschedule or a cancellation repeats it, with a higher sequence.
    ics_uid: Mapped[str | None] = mapped_column(String(255))
    ics_sequence: Mapped[int] = mapped_column(default=0, server_default="0")
    # Set on a change nobody we know sent: the event it would change if the user agrees.
    replaces_id: Mapped[int | None] = mapped_column(
        ForeignKey("calendar_events.id", ondelete="CASCADE"), index=True
    )
    cancels: Mapped[bool] = mapped_column(default=False, server_default="false")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    email: Mapped["Email"] = relationship()
    replaces: Mapped["CalendarEvent | None"] = relationship(remote_side=[id])

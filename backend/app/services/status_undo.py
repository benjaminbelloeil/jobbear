"""Undo the latest status change: a wrong read by the AI, or a misclick.

`status_rules` says where an application may go next. An undo is not a next step: it says the
change never happened. So it doesn't go through the transition table (which has no way back to
APPLIED, on purpose); it returns to the `from_status` the change itself recorded.

Nothing is deleted. The wrong change keeps its row, and the undo adds one of its own whose
`undoes_id` points at it. A change "stands" if it is neither undone nor an undo, and only
standing changes count: in the stats, for the last activity, and for what is history to the
email sync. The rule is StatusEvent.stands() in SQL, Application.standing_events in Python.

Only the latest standing change can be undone. To take back an older one, undo the newer ones
first: each change starts from the one before it, so pulling one out of the middle would leave
a history that doesn't add up.
"""

from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Application, ApplicationStatus, EventSource, StatusEvent
from app.services.calendar import question_dates
from app.services.status_rules import default_next_action


class EventNotFoundError(Exception):
    def __init__(self, event_id: int) -> None:
        super().__init__(f"Status change with id '{event_id}' not found.")


class CannotUndoError(Exception):
    """The change exists, but there is nothing to undo about it (any more)."""


def undo_change(db: Session, application: Application, event_id: int) -> StatusEvent:
    """Take back the change `event_id` and return the row that says so. The caller commits.

    The caller names the change instead of asking for "the last one", so a double click or an
    old tab can't undo a second change by accident: it gets CannotUndoError.
    """
    # Locked first: two undos at once run one after the other, and the second sees the first.
    db.refresh(application, with_for_update=True)
    events = list(
        db.scalars(
            select(StatusEvent)
            .where(StatusEvent.application_id == application.id)
            # By id, the order they were applied in. An email's change is dated when the email
            # came, so the newest date is not always the latest change.
            .order_by(StatusEvent.id)
        )
    )
    event = next((e for e in events if e.id == event_id), None)
    if event is None:
        raise EventNotFoundError(event_id)
    if any(e.undoes_id == event.id for e in events):
        raise CannotUndoError("This change was already undone.")
    undone = {e.undoes_id for e in events}
    standing = [e for e in events if e.undoes_id is None and e.id not in undone]
    if event.from_status is None or event is not standing[-1]:
        raise CannotUndoError("Only the latest status change can be undone.")

    now = datetime.now(UTC)
    application.status = event.from_status
    application.next_action = default_next_action(event.from_status)
    application.last_activity_at = _last_activity(application, event, standing[:-1], now)
    if event.email_id is not None:
        question_dates(db, event.email_id, event.to_status)

    undo = StatusEvent(
        application_id=application.id,
        from_status=event.to_status,
        to_status=event.from_status,
        source=EventSource.MANUAL,
        occurred_at=now,
        undoes_id=event.id,
    )
    db.add(undo)
    return undo


def _last_activity(
    application: Application, undone: StatusEvent, remaining: list[StatusEvent], now: datetime
) -> datetime | None:
    """When something last happened, now that `undone` didn't.

    Undoing GHOSTED is the user saying "not dead yet", which is activity. With the old date,
    the daily job would ghost the application again the same night.

    SYSTEM changes don't count: ghosting is the absence of activity, and the Notion import
    dates its steps with the day of the import. The first event always has the real date.
    """
    if undone.to_status == ApplicationStatus.GHOSTED:
        return now
    moments = [
        e.occurred_at for e in remaining if e.from_status is None or e.source != EventSource.SYSTEM
    ]
    return max(moments, default=application.last_activity_at)

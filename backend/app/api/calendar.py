from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, status

from app.api.deps import CurrentUser, DbSession
from app.schemas.calendar import CalendarRead, ConfirmEvent
from app.services.calendar import (
    EventNotFoundError,
    TimeNeededError,
    confirm_event,
    dismiss_event,
    read_calendar,
)

router = APIRouter(prefix="/calendar", tags=["calendar"])


@router.get("", response_model=CalendarRead)
def get_calendar(db: DbSession, user: CurrentUser) -> CalendarRead:
    """Interviews, deadlines and follow-ups, plus the dates JobBear isn't sure about."""
    return read_calendar(db, user.id, datetime.now(UTC))


@router.post(
    "/{event_id}/confirm",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={404: {"description": "No such event."}, 422: {"description": "A time is needed."}},
)
def confirm(event_id: int, payload: ConfirmEvent, db: DbSession, user: CurrentUser) -> None:
    """Put a questioned date on the calendar, as it is or corrected."""
    try:
        confirm_event(db, user.id, event_id, day=payload.day, starts_at=payload.starts_at)
    except EventNotFoundError as e:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(e)) from e
    except TimeNeededError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e


@router.post(
    "/{event_id}/dismiss",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={404: {"description": "No such event."}},
)
def dismiss(event_id: int, db: DbSession, user: CurrentUser) -> None:
    """Not an event, or not wanted on the calendar. The email itself doesn't change."""
    try:
        dismiss_event(db, user.id, event_id)
    except EventNotFoundError as e:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(e)) from e

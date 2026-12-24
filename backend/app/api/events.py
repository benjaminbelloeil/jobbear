from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from app.api.deps import CurrentUser, DbSession
from app.models.application import Application
from app.models.status_event import StatusEvent
from app.schemas.application import ApplicationDetail
from app.schemas.event import StatusEventRead
from app.services import status_undo
from app.services.ownership import get_owned

router = APIRouter(prefix="/applications", tags=["events"])


@router.get("/{application_id}/events", response_model=list[StatusEventRead])
def list_events(application_id: int, db: DbSession, user: CurrentUser) -> list[StatusEventRead]:
    """Return the application's status history, oldest first. 404 if it doesn't exist."""
    db_application = get_owned(db, Application, application_id, user.id)
    if db_application is None:
        raise HTTPException(
            status_code=404,
            detail=f"Application with id '{application_id}' not found.",
        )
    events = list(
        db.scalars(
            select(StatusEvent)
            .where(StatusEvent.application_id == application_id)
            .order_by(StatusEvent.occurred_at, StatusEvent.id)
        )
    )
    return [StatusEventRead.model_validate(event) for event in events]


@router.post("/{application_id}/events/{event_id}/undo", response_model=ApplicationDetail)
def undo_event(
    application_id: int, event_id: int, db: DbSession, user: CurrentUser
) -> ApplicationDetail:
    """Take back the latest status change and return the application as it is now.

    404 if the application or the change doesn't exist, 409 if the change was already undone or
    isn't the latest one. The rules live in `services.status_undo`.
    """
    db_application = get_owned(db, Application, application_id, user.id)
    if db_application is None:
        raise HTTPException(
            status_code=404,
            detail=f"Application with id '{application_id}' not found.",
        )
    try:
        status_undo.undo_change(db, db_application, event_id)
    except status_undo.EventNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e
    except status_undo.CannotUndoError as e:
        raise HTTPException(status_code=409, detail=str(e)) from e
    db.commit()
    db.refresh(db_application)
    return ApplicationDetail.model_validate(db_application)

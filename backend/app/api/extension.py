"""The browser extension's routes.

Two kinds of key. `connections_router` is for the signed-in website (JWT, mounted in main.py):
connect and disconnect a browser. `router` is for the extension: its own key, which opens these
routes only. So a leaked extension key can add a job or undo one just added, but never read emails,
notes or resumes.
"""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPBearer
from fastapi.security.http import HTTPAuthorizationCredentials

from app.api.deps import CurrentUser, DbSession
from app.api.postings import check_lookup_limit
from app.models import Application, ExtensionConnection, User
from app.schemas.extension import (
    ConnectionCreate,
    ConnectionRead,
    ExtensionAccount,
    JobCheck,
    JobSave,
    JobSaved,
    JobSeen,
    PostingFound,
    SavedJob,
)
from app.services import extension, mailbox
from app.services.ownership import get_owned

connections_router = APIRouter(prefix="/extension/connections", tags=["extension"])


@connections_router.get("", response_model=list[ConnectionRead])
def list_connections(db: DbSession, user: CurrentUser) -> list[ExtensionConnection]:
    return extension.connections(db, user)


@connections_router.post("", response_model=ConnectionRead, status_code=status.HTTP_201_CREATED)
def add_connection(
    payload: ConnectionCreate, db: DbSession, user: CurrentUser
) -> ExtensionConnection:
    """Let one browser's extension save jobs to this account."""
    connection = extension.connect(db, user, payload.key_hash)
    if connection is None:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "This browser's extension is connected to another account. Disconnect it first.",
        )
    return connection


@connections_router.delete("/{connection_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_connection(connection_id: int, db: DbSession, user: CurrentUser) -> None:
    connection = get_owned(db, ExtensionConnection, connection_id, user.id)
    if connection is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That browser is already disconnected.")
    db.delete(connection)
    db.commit()


_bearer = HTTPBearer(auto_error=False, scheme_name="ExtensionKey")


def get_connection(
    db: DbSession, sent: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)]
) -> ExtensionConnection:
    connection = extension.connection_for(db, sent.credentials) if sent else None
    if connection is None:
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            "The extension isn't connected.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return connection


Connection = Annotated[ExtensionConnection, Depends(get_connection)]


def get_extension_user(db: DbSession, connection: Connection) -> User:
    return db.get_one(User, connection.user_id)


ExtensionUser = Annotated[User, Depends(get_extension_user)]

# The key is checked for the whole router, so a route added here can't forget it.
router = APIRouter(prefix="/extension", tags=["extension"], dependencies=[Depends(get_connection)])


def _saved(application: Application) -> SavedJob:
    return SavedJob(
        id=application.id,
        company=application.company.name,
        position=application.position,
        status=application.status,
        applied_at=application.applied_at,
        has_posting=bool(application.posting_text),
    )


@router.get("/me", response_model=ExtensionAccount)
def read_account(user: ExtensionUser) -> ExtensionAccount:
    return ExtensionAccount(email=user.email)


@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
def disconnect(db: DbSession, connection: Connection) -> None:
    """The extension's own Disconnect: its key stops working."""
    db.delete(connection)
    db.commit()


@router.post("/check", response_model=JobCheck)
def check_job(payload: JobSeen, db: DbSession, user: ExtensionUser) -> JobCheck:
    """Is this job already in the account? Looked up before saving, so it isn't added twice."""
    application = extension.already_saved(db, user, payload)
    return JobCheck(saved=_saved(application) if application else None)


@router.post(
    "/posting",
    response_model=PostingFound,
    responses={
        404: {"description": "Not found on the company's own job board."},
        429: {"description": "Too many lookups in the last hour."},
    },
)
def find_posting(payload: JobSeen, user: ExtensionUser) -> PostingFound:
    """The job's description from its link or the company's own job board. Saves nothing."""
    check_lookup_limit(user.id)
    found = extension.look_for_posting(payload)
    if found is None:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, "This exact job isn't on the company's own job board."
        )
    return found


@router.post("/applications", response_model=JobSaved, status_code=status.HTTP_201_CREATED)
def save_job(payload: JobSave, db: DbSession, user: ExtensionUser) -> JobSaved:
    """Save the job, or complete the application the user already has for it.

    Looked up again here: a confirmation email may have added it since the panel opened.
    """
    existing = None
    if payload.application_id is not None:
        existing = get_owned(db, Application, payload.application_id, user.id)
        if existing is None:
            raise HTTPException(
                status.HTTP_404_NOT_FOUND, "That application is gone. Save it as a new one."
            )
    elif not payload.separate:
        existing = extension.already_saved(db, user, payload)
    application = extension.save_job(db, user, payload, existing)
    return JobSaved(**_saved(application).model_dump(), created=existing is None)


def _just_saved(application_id: int, db: DbSession, user: ExtensionUser) -> Application:
    """The application in the address, if the panel may still take it back."""
    application = get_owned(db, Application, application_id, user.id)
    if application is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "That application is already gone.")
    if not extension.can_undo(application, datetime.now(UTC)):
        raise HTTPException(
            status.HTTP_409_CONFLICT, "It's too late to undo that here. Open it in JobBear."
        )
    return application


JustSaved = Annotated[Application, Depends(_just_saved)]


@router.delete("/applications/{application_id}", status_code=status.HTTP_204_NO_CONTENT)
def undo_save(application: JustSaved, db: DbSession) -> None:
    mailbox.forget_application(db, application.id)
    db.delete(application)
    db.commit()


@router.delete("/applications/{application_id}/posting", status_code=status.HTTP_204_NO_CONTENT)
def remove_posting(application: JustSaved, db: DbSession) -> None:
    """The description the panel added by itself was another job's."""
    extension.remove_posting(db, application)

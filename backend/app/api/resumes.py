from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Form, HTTPException, Response, UploadFile, status

from app.api.deps import CurrentUser, DbSession
from app.models import Resume
from app.schemas.resume import ResumeRead
from app.services.ownership import get_owned
from app.services.resumes import (
    ResumeNameTakenError,
    ResumeRejectedError,
    add_resume,
    list_resumes,
    read_resume,
    update_resume,
)

router = APIRouter(prefix="/resumes", tags=["resumes"])


def _owned(db: DbSession, resume_id: int, user: CurrentUser) -> Resume:
    resume = get_owned(db, Resume, resume_id, user.id)
    if resume is None:
        raise HTTPException(status_code=404, detail=f"Resume with id '{resume_id}' not found.")
    return resume


def _rejected(error: ResumeRejectedError) -> HTTPException:
    code = (
        status.HTTP_413_CONTENT_TOO_LARGE
        if error.too_large
        else status.HTTP_422_UNPROCESSABLE_CONTENT
    )
    return HTTPException(code, str(error))


@router.get("", response_model=list[ResumeRead])
def get_resumes(db: DbSession, user: CurrentUser) -> list[ResumeRead]:
    """Every resume version with its reply and interview rates."""
    return list_resumes(db, user.id)


@router.post(
    "",
    response_model=ResumeRead,
    status_code=status.HTTP_201_CREATED,
    responses={
        409: {"description": "A version with this name exists."},
        413: {"description": "The file is larger than 5 MB."},
        422: {"description": "Not a PDF, or too many versions."},
    },
)
def upload_resume(
    file: UploadFile, db: DbSession, user: CurrentUser, name: Annotated[str | None, Form()] = None
) -> ResumeRead:
    """Store a PDF as a new version, named after the file unless a name is given."""
    try:
        return read_resume(db, add_resume(db, user.id, file.filename, file.file, name))
    except ResumeRejectedError as e:
        raise _rejected(e) from e
    except ResumeNameTakenError as e:
        raise HTTPException(status.HTTP_409_CONFLICT, str(e)) from e


@router.patch("/{resume_id}", response_model=ResumeRead)
def change_resume(
    resume_id: int,
    db: DbSession,
    user: CurrentUser,
    name: Annotated[str | None, Form()] = None,
    file: UploadFile | None = None,
    is_default: Annotated[bool | None, Form()] = None,
) -> ResumeRead:
    """Rename a version, replace its PDF, or make it the default.

    Applications sent with it stay linked.
    """
    resume = _owned(db, resume_id, user)
    try:
        update_resume(
            db,
            resume,
            name=name,
            file_name=file.filename if file else None,
            stream=file.file if file else None,
            is_default=is_default,
        )
    except ResumeRejectedError as e:
        raise _rejected(e) from e
    except ResumeNameTakenError as e:
        raise HTTPException(status.HTTP_409_CONFLICT, str(e)) from e
    return read_resume(db, resume)


@router.get("/{resume_id}/file", response_class=Response)
def download_resume(resume_id: int, db: DbSession, user: CurrentUser) -> Response:
    """The PDF, always as a download: a stored file is never opened on the API's own origin."""
    resume = _owned(db, resume_id, user)
    return Response(
        resume.data,
        media_type="application/pdf",
        headers={
            # filename*: the name can hold accents, which a plain header can't.
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(resume.file_name)}",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
        },
    )


@router.delete("/{resume_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_resume(resume_id: int, db: DbSession, user: CurrentUser) -> None:
    """Delete a version. Its applications stay, with no resume recorded (ON DELETE SET NULL)."""
    db.delete(_owned(db, resume_id, user))
    db.commit()

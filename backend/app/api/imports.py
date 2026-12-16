from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, UploadFile, status

from app.api.deps import CurrentUser, DbSession
from app.schemas.imports import ImportResult
from app.services.notion_import import UploadRejectedError, import_upload

router = APIRouter(prefix="/import", tags=["import"])


@router.post(
    "/notion",
    response_model=ImportResult,
    responses={
        413: {"description": "The file is larger than 2 MB."},
        422: {"description": "Not a CSV, not UTF-8, or missing a required column."},
    },
)
def import_notion(
    file: UploadFile,
    db: DbSession,
    user: CurrentUser,
    dry_run: Annotated[bool, Query(description="Preview only; change nothing.")] = True,
) -> ImportResult:
    """Import a Notion "DB Applications" CSV export, the same way the command line does.

    Two calls, same file: first `dry_run=true` (the default) to show what would happen,
    then `dry_run=false` to do it. The server keeps nothing between them, so the preview
    can't go stale and an abandoned preview leaves nothing behind.

    Re-importing is safe: rows already present are skipped (and fill in empty details).

    A plain `def`, not `async def`: the import is synchronous database work, so FastAPI
    runs it in a worker thread instead of blocking every other request while it runs.
    """
    try:
        return import_upload(db, file.filename, file.file, user.id, dry_run)
    except UploadRejectedError as e:
        code = (
            status.HTTP_413_CONTENT_TOO_LARGE
            if e.too_large
            else status.HTTP_422_UNPROCESSABLE_CONTENT
        )
        raise HTTPException(code, str(e)) from e

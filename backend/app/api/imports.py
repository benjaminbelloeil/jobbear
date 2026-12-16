import io
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, UploadFile, status

from app.api.deps import DbSession
from app.schemas.imports import ImportResult, ImportWarning
from app.scripts.import_notion_csv import MissingColumnsError, import_rows

router = APIRouter(prefix="/import", tags=["import"])

# A 255-row Notion export is about 100 KB; 2 MB leaves room for years of applications
# while refusing anything that is clearly not that export.
MAX_UPLOAD_BYTES = 2 * 1024 * 1024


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
    if not (file.filename or "").lower().endswith(".csv"):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "Choose the .csv file from your Notion export (Export → Markdown & CSV).",
        )
    # Read one byte past the limit: enough to tell "too big" without reading it all.
    data = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "The file is larger than 2 MB.")
    try:
        # utf-8-sig drops the byte-order mark Notion puts at the start.
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError as e:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "This file isn't UTF-8 text. Export it from Notion again as CSV.",
        ) from e

    try:
        # newline="": the csv module handles line endings itself, including line breaks
        # inside quoted cells (a multi-line note).
        report = import_rows(db, io.StringIO(text, newline=""), dry_run=dry_run, source="The file")
    except MissingColumnsError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e)) from e

    return ImportResult(
        dry_run=dry_run,
        created=report.created,
        companies_created=report.companies_created,
        duplicates=report.duplicates,
        filled=report.filled,
        skipped=report.skipped,
        warnings=[ImportWarning(row=row, message=message) for row, message in report.warnings],
    )

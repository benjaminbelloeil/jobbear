"""Import an uploaded Notion CSV (POST /import/notion). The router only maps errors to HTTP.

Checks the file (a .csv, at most MAX_UPLOAD_BYTES, UTF-8), then runs the same importer as
the command line (scripts.import_notion_csv.import_rows) and turns its report into an
ImportResult.
"""

import io
from typing import BinaryIO

from sqlalchemy.orm import Session

from app.schemas.imports import ImportResult, ImportWarning
from app.scripts.import_notion_csv import MissingColumnsError, import_rows

# A 255-row Notion export is about 100 KB; 2 MB leaves room for years of applications
# while refusing anything that is clearly not that export.
MAX_UPLOAD_BYTES = 2 * 1024 * 1024


class UploadRejectedError(Exception):
    """The file can't be imported. `too_large` separates 413 from 422 for the router."""

    def __init__(self, message: str, *, too_large: bool = False) -> None:
        super().__init__(message)
        self.too_large = too_large


def import_upload(
    db: Session, filename: str | None, stream: BinaryIO, user_id: int, dry_run: bool
) -> ImportResult:
    if not (filename or "").lower().endswith(".csv"):
        raise UploadRejectedError(
            "Choose the .csv file from your Notion export (Export → Markdown & CSV)."
        )
    # Read one byte past the limit: enough to tell "too big" without reading it all.
    data = stream.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise UploadRejectedError("The file is larger than 2 MB.", too_large=True)
    try:
        # utf-8-sig drops the byte-order mark Notion puts at the start.
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError as e:
        raise UploadRejectedError(
            "This file isn't UTF-8 text. Export it from Notion again as CSV."
        ) from e
    try:
        # newline="": the csv module handles line endings itself, including line breaks
        # inside quoted cells (a multi-line note).
        report = import_rows(
            db, io.StringIO(text, newline=""), user_id, dry_run=dry_run, source="The file"
        )
    except MissingColumnsError as e:
        raise UploadRejectedError(str(e)) from e
    return ImportResult(
        dry_run=dry_run,
        created=report.created,
        companies_created=report.companies_created,
        duplicates=report.duplicates,
        filled=report.filled,
        skipped=report.skipped,
        warnings=[ImportWarning(row=row, message=message) for row, message in report.warnings],
    )

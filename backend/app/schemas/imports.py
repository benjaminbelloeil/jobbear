from pydantic import BaseModel


class ImportWarning(BaseModel):
    # Row number as a spreadsheet shows it (row 1 is the header).
    row: int
    message: str


class ImportResult(BaseModel):
    """What an import did, or would do (dry_run). Same counts as the command line prints."""

    dry_run: bool
    created: int
    companies_created: int
    duplicates: int
    # Of the duplicates: existing applications that got empty details filled.
    filled: int
    skipped: int
    warnings: list[ImportWarning]

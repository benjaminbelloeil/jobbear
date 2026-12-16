"""Import the Notion "DB Applications" CSV export.

Usage:
    cd backend && uv run python -m app.scripts.import_notion_csv path/to/export.csv [--dry-run]

Required Notion columns: Company, Position, Status, Application Date
Optional Notion columns: Next Action, Source

Status mapping (Notion -> JobBear), case-insensitive:
    Applied -> APPLIED, Online Assessment / OA -> OA, Interviewed / Interviewing -> INTERVIEWING,
    Offer -> OFFER, Accepted -> ACCEPTED, Rejected -> REJECTED, Ghosted -> GHOSTED,
    Withdrawn -> WITHDRAWN

Next Action mapping:
    Follow up -> FOLLOW_UP, Waiting -> WAITING, Prepare OA -> PREPARE_OA,
    Prepare Interview -> PREPARE_INTERVIEW, Send email -> SEND_EMAIL, Decide -> DECIDE,
    Rejected / Ghosted / None -> NONE, empty -> the status's default next action

Source mapping (column optional; missing or empty -> OTHER):
    ATS -> ATS, Referral -> REFERRAL, LinkedIn -> LINKEDIN, Company site / Website -> COMPANY_SITE,
    Other -> OTHER

Rules:
    - Companies are matched case-insensitively on name and created when missing.
    - Duplicate key: (company name, position, applied date), names compared case-insensitively.
      A row whose key already exists in the database (or earlier in the same file) is skipped,
      so running the same export twice creates nothing the second time.
    - Every application gets a creation event (None -> APPLIED, source SYSTEM,
      note "Imported from Notion"). A later imported status is reached through
      `change_status`, one allowed step at a time (e.g. ACCEPTED = APPLIED -> OFFER -> ACCEPTED),
      so the history obeys the same transition rules as the rest of the app.
    - Rows with an unknown status, a missing company/position, or an unreadable date are skipped
      with a warning naming the row. An unknown Next Action or Source keeps the row, uses the
      default, and warns.
    - --dry-run does all of the above, prints the report, then rolls back.
"""

import argparse
import csv
import sys
from collections import deque
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    Application,
    ApplicationSource,
    ApplicationStatus,
    Company,
    EventSource,
    NextAction,
    StatusEvent,
)
from app.services.status_rules import ALLOWED_TRANSITIONS, change_status, default_next_action

IMPORT_NOTE = "Imported from Notion"

REQUIRED_COLUMNS = ("Company", "Position", "Status", "Application Date")

STATUS_MAP: dict[str, ApplicationStatus] = {
    "applied": ApplicationStatus.APPLIED,
    "oa": ApplicationStatus.OA,
    "online assessment": ApplicationStatus.OA,
    "interviewed": ApplicationStatus.INTERVIEWING,
    "interviewing": ApplicationStatus.INTERVIEWING,
    "interview": ApplicationStatus.INTERVIEWING,
    "offer": ApplicationStatus.OFFER,
    "accepted": ApplicationStatus.ACCEPTED,
    "rejected": ApplicationStatus.REJECTED,
    "ghosted": ApplicationStatus.GHOSTED,
    "withdrawn": ApplicationStatus.WITHDRAWN,
}

NEXT_ACTION_MAP: dict[str, NextAction] = {
    "follow up": NextAction.FOLLOW_UP,
    "waiting": NextAction.WAITING,
    "prepare oa": NextAction.PREPARE_OA,
    "prepare interview": NextAction.PREPARE_INTERVIEW,
    "send email": NextAction.SEND_EMAIL,
    "decide": NextAction.DECIDE,
    "rejected": NextAction.NONE,
    "ghosted": NextAction.NONE,
    "none": NextAction.NONE,
}

SOURCE_MAP: dict[str, ApplicationSource] = {
    "ats": ApplicationSource.ATS,
    "referral": ApplicationSource.REFERRAL,
    "linkedin": ApplicationSource.LINKEDIN,
    "company site": ApplicationSource.COMPANY_SITE,
    "website": ApplicationSource.COMPANY_SITE,
    "other": ApplicationSource.OTHER,
}

# Notion writes "September 3, 2026"; the others cover hand-edited or re-saved exports.
DATE_FORMATS = ("%B %d, %Y", "%b %d, %Y", "%Y-%m-%d", "%m/%d/%Y")


class MissingColumnsError(Exception):
    """Raised when the CSV header lacks one of REQUIRED_COLUMNS."""


@dataclass
class ImportReport:
    created: int = 0
    duplicates: int = 0
    skipped: int = 0
    companies_created: int = 0
    # (row number as shown in a spreadsheet, message). Row 1 is the header.
    warnings: list[tuple[int, str]] = field(default_factory=list)

    def warn(self, row: int, message: str) -> None:
        self.warnings.append((row, message))

    def summary(self, dry_run: bool) -> str:
        prefix = "[dry run] would create" if dry_run else "Created"
        lines = [
            f"{prefix} {self.created} application(s), {self.companies_created} new company(ies).",
            f"Skipped {self.duplicates} duplicate(s) and {self.skipped} invalid row(s).",
        ]
        if self.warnings:
            lines.append(f"{len(self.warnings)} warning(s):")
            lines.extend(f"  row {row}: {message}" for row, message in self.warnings)
        return "\n".join(lines)


def _normalize(value: str | None) -> str:
    """Trim and collapse whitespace; `None` (short CSV rows) becomes ""."""
    return " ".join((value or "").split())


def parse_notion_date(raw: str) -> date | None:
    """Parse a Notion date cell, or return None if no known format matches.

    A date range ("September 3, 2026 → September 5, 2026") uses its start date.
    """
    value = _normalize(raw.split("→")[0])
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(value, fmt).date()
        except ValueError:
            continue
    return None


def applied_moment(applied_at: date) -> datetime:
    """The timestamp for "applied on this day": noon UTC, not midnight.

    Notion only has a date. Midnight UTC is the evening before anywhere west of UTC, so
    the timeline showed every imported application a day early. Noon UTC lands on the same
    calendar day from UTC-11 to UTC+11.
    """
    return datetime.combine(applied_at, time(12), tzinfo=UTC)


def repair_imported_dates(db: Session, dry_run: bool = False) -> tuple[int, int]:
    """Fix applications imported before the date fixes above. Returns (apps, events) fixed.

    Only touches applications whose whole history came from the import (every event has
    the import note), so anything you changed by hand since the import is left alone.
    For those it sets last_activity_at, and the creation event's occurred_at, to
    applied_moment(applied_at). Safe to run twice: the second run changes nothing.
    """
    apps_fixed = 0
    events_fixed = 0
    imported = db.scalars(
        select(Application).where(
            Application.status_events.any(
                (StatusEvent.from_status.is_(None)) & (StatusEvent.note == IMPORT_NOTE)
            )
        )
    ).all()
    for application in imported:
        if any(event.note != IMPORT_NOTE for event in application.status_events):
            continue
        moment = applied_moment(application.applied_at)
        changed = False
        if application.last_activity_at != moment:
            application.last_activity_at = moment
            changed = True
        for event in application.status_events:
            if event.from_status is None and event.occurred_at != moment:
                event.occurred_at = moment
                events_fixed += 1
                changed = True
        apps_fixed += int(changed)
    if dry_run:
        db.rollback()
    else:
        db.commit()
    return apps_fixed, events_fixed


def status_path(target: ApplicationStatus) -> list[ApplicationStatus]:
    """Shortest list of allowed steps from APPLIED to `target` (APPLIED itself excluded).

    Breadth-first search over ALLOWED_TRANSITIONS. Neighbours are visited in enum order so the
    result does not depend on set iteration order.
    """
    start = ApplicationStatus.APPLIED
    previous: dict[ApplicationStatus, ApplicationStatus | None] = {start: None}
    queue = deque([start])
    while queue:
        current = queue.popleft()
        if current == target:
            break
        for candidate in ApplicationStatus:
            if candidate in ALLOWED_TRANSITIONS[current] and candidate not in previous:
                previous[candidate] = current
                queue.append(candidate)
    if target not in previous:
        raise ValueError(f"No allowed path from {start} to {target}")
    path: list[ApplicationStatus] = []
    step: ApplicationStatus | None = target
    while step is not None and step != start:
        path.append(step)
        step = previous[step]
    return list(reversed(path))


def _find_company(db: Session, name: str) -> Company | None:
    return db.scalars(select(Company).where(func.lower(Company.name) == name.lower())).first()


def _application_exists(db: Session, company: Company, position: str, applied_at: date) -> bool:
    stmt = select(Application.id).where(
        Application.company_id == company.id,
        func.lower(Application.position) == position.lower(),
        Application.applied_at == applied_at,
    )
    return db.scalars(stmt.limit(1)).first() is not None


def import_csv(db: Session, csv_path: Path, dry_run: bool = False) -> ImportReport:
    """Import rows from `csv_path` and return a report of what happened.

    Commits on success. With `dry_run`, rolls back instead, so the database is unchanged.
    Raises MissingColumnsError if a required column is missing.
    """
    report = ImportReport()
    # utf-8-sig: Notion exports start with a byte-order mark that would otherwise end up in
    # the first column name ("﻿Company").
    with csv_path.open(newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        header = [_normalize(name) for name in reader.fieldnames or []]
        missing = [column for column in REQUIRED_COLUMNS if column not in header]
        if missing:
            raise MissingColumnsError(
                f"{csv_path} is missing column(s): {', '.join(missing)}. "
                f"Found: {', '.join(header) or 'no header'}."
            )
        reader.fieldnames = header
        companies: dict[str, Company] = {}

        for row_number, row in enumerate(reader, start=2):
            company_name = _normalize(row.get("Company"))
            position = _normalize(row.get("Position"))
            if not company_name or not position:
                report.skipped += 1
                report.warn(row_number, "missing Company or Position, row skipped")
                continue

            raw_status = _normalize(row.get("Status"))
            status = STATUS_MAP.get(raw_status.casefold())
            if status is None:
                report.skipped += 1
                report.warn(row_number, f"unknown Status {raw_status!r}, row skipped")
                continue

            raw_date = _normalize(row.get("Application Date"))
            applied_at = parse_notion_date(raw_date)
            if applied_at is None:
                report.skipped += 1
                report.warn(row_number, f"unreadable Application Date {raw_date!r}, row skipped")
                continue

            raw_action = _normalize(row.get("Next Action"))
            next_action = NEXT_ACTION_MAP.get(raw_action.casefold()) if raw_action else None
            if raw_action and next_action is None:
                report.warn(row_number, f"unknown Next Action {raw_action!r}, using default")

            raw_source = _normalize(row.get("Source"))
            source = SOURCE_MAP.get(raw_source.casefold(), ApplicationSource.OTHER)
            if raw_source and raw_source.casefold() not in SOURCE_MAP:
                report.warn(row_number, f"unknown Source {raw_source!r}, using OTHER")

            key = company_name.casefold()
            company = companies.get(key) or _find_company(db, company_name)
            if company is None:
                company = Company(name=company_name)
                db.add(company)
                db.flush()  # assigns company.id for the duplicate check below
                report.companies_created += 1
            companies[key] = company

            if _application_exists(db, company, position, applied_at):
                report.duplicates += 1
                continue

            applied_dt = applied_moment(applied_at)
            application = Application(
                company=company,
                position=position,
                source=source,
                status=ApplicationStatus.APPLIED,
                next_action=default_next_action(ApplicationStatus.APPLIED),
                applied_at=applied_at,
                # Ghosting (5.1) reads this: an old APPLIED import must look old, not fresh.
                last_activity_at=applied_dt,
            )
            application.status_events.append(
                StatusEvent(
                    from_status=None,
                    to_status=ApplicationStatus.APPLIED,
                    source=EventSource.SYSTEM,
                    note=IMPORT_NOTE,
                    occurred_at=applied_dt,
                )
            )
            db.add(application)
            for step in status_path(status):
                change_status(db, application, step, EventSource.SYSTEM, note=IMPORT_NOTE)
            # change_status stamps last_activity_at with "now" (the import run). Notion has no
            # date for the later steps, so the applied date is the last activity we know of.
            application.last_activity_at = applied_dt
            if next_action is not None:
                application.next_action = next_action
            # Flush per row so the duplicate check sees rows created earlier in this file
            # (the session factory has autoflush off).
            db.flush()
            report.created += 1

    if dry_run:
        db.rollback()
    else:
        db.commit()
    return report


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("csv_path", type=Path, nargs="?")
    parser.add_argument("--dry-run", action="store_true", help="Parse and report; write nothing.")
    parser.add_argument(
        "--repair-dates",
        action="store_true",
        help="Fix the dates of applications imported before the date fix (no CSV needed).",
    )
    args = parser.parse_args(argv)
    if not args.repair_dates and args.csv_path is None:
        parser.error("csv_path is required unless --repair-dates is given")
    return args


def main(argv: list[str] | None = None) -> int:
    from app.db import SessionLocal

    args = parse_args(argv)
    if args.repair_dates:
        db = SessionLocal()
        try:
            apps, events = repair_imported_dates(db, dry_run=args.dry_run)
        finally:
            db.close()
        verb = "Would fix" if args.dry_run else "Fixed"
        print(f"{verb} {apps} application(s) and {events} applied event(s).")
        return 0
    if not args.csv_path.is_file():
        print(f"error: {args.csv_path} is not a file", file=sys.stderr)
        return 2
    db = SessionLocal()
    try:
        report = import_csv(db, args.csv_path, dry_run=args.dry_run)
    except MissingColumnsError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    finally:
        db.close()
    print(report.summary(dry_run=args.dry_run))
    return 0


if __name__ == "__main__":
    sys.exit(main())

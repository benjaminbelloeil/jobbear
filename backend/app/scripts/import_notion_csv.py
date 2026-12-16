"""Import the Notion "DB Applications" CSV export.

Usage:
    cd backend && uv run python -m app.scripts.import_notion_csv path/to/export.csv \
        [--dry-run] [--email you@example.com]

Imports into the owner's account (ADMIN_EMAIL) unless --email names another one.

Required Notion columns: Company, Position, Status, Application Date
Optional Notion columns: Next Action, Source, Website, Region, Salary, Needs Sponsorship, OA
(Contact and Resume Applied are ignored: Notion exports them as links to other pages.)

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
    Jobright / Indeed / Glassdoor / Wellfound / Handshake / Job board -> ATS, Other -> OTHER

Extra columns (what makes email matching and the posting lookup work later):
    - Website -> application.job_url. When the link is on the company's own site (not an ATS
      or job board, see JOB_SITE_DOMAINS and matching.ATS_DOMAINS), it also fills the
      company's website and domain, so emails from that domain match (matching rule 1).
    - Region -> application.location; "Remote" sets remote=True instead; "Other" is dropped.
    - Salary, Needs Sponsorship (Yes/No) and OA -> a short "From Notion" block in notes.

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
    - A duplicate row still fills the extra fields above where the application or company
      has none yet (reported as "filled"). Nothing you entered is ever overwritten, so
      re-running an export after this importer learned a new column backfills old imports.
    - --dry-run does all of the above, prints the report, then rolls back.
"""

import argparse
import csv
import sys
from collections import deque
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time
from pathlib import Path
from typing import TextIO
from urllib.parse import urlsplit

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.integrations.matching import is_ats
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
    # Job boards and aggregators: shown as "Job board / ATS".
    "jobright": ApplicationSource.ATS,
    "indeed": ApplicationSource.ATS,
    "glassdoor": ApplicationSource.ATS,
    "wellfound": ApplicationSource.ATS,
    "handshake": ApplicationSource.ATS,
    "job board": ApplicationSource.ATS,
}

# Job sites seen in Notion links that are not the employer's own domain (ATS hosts are in
# matching.ATS_DOMAINS already). A link here still becomes job_url, but never a company domain.
JOB_SITE_DOMAINS: frozenset[str] = frozenset(
    {
        "myworkdayjobs.com",
        "oraclecloud.com",
        "ultipro.com",
        "adp.com",
        "avature.net",
        "isolvedhire.com",
        "careerplug.com",
        "dover.com",
        "gem.com",
        "jobright.ai",
        "dice.com",
        "google.com",
        "accel.com",
        "gradireland.com",
        "puentetalent.com",
        "careers.com",
        "ziprecruiter.com",
        "simplify.jobs",
        "builtin.com",
        "joinhandshake.com",
    }
)

# Second-level labels that are not a name: "co.uk", "com.br" keep three labels.
_GENERIC_SLDS = frozenset({"co", "com", "org", "net", "ac", "gov", "edu"})

# Notion's Region values that say nothing about where the job is.
_EMPTY_REGIONS = frozenset({"other", "unknown", "n/a"})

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
    # Existing applications that got empty fields filled from the extra columns.
    filled: int = 0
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
        if self.filled:
            verb = "would fill" if dry_run else "filled"
            lines.append(f"Of the duplicates, {verb} missing details on {self.filled}.")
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


@dataclass(frozen=True)
class RowDetails:
    """The optional columns of one row, already cleaned. None/False = nothing to set."""

    job_url: str | None = None
    # OTHER means "unknown", so it is the one source a later import may replace.
    source: ApplicationSource = ApplicationSource.OTHER
    company_website: str | None = None
    company_domain: str | None = None
    location: str | None = None
    remote: bool = False
    notes: str | None = None


def registrable_domain(host: str) -> str:
    """'careers.stripe.com' -> 'stripe.com'; 'jobs.example.co.uk' -> 'example.co.uk'.

    A two-rule heuristic, not the Public Suffix List: good enough for a company's own site,
    and a miss only means the email matcher falls back to the company name.
    """
    labels = host.lower().rstrip(".").split(".")
    keep = 2
    if len(labels) >= 3 and len(labels[-1]) == 2 and labels[-2] in _GENERIC_SLDS:
        keep = 3
    return ".".join(labels[-keep:])


def parse_website(raw: str) -> tuple[str | None, str | None, str | None]:
    """A Website cell -> (job_url, company_website, company_domain), each None if unusable.

    Only http(s) links count. The company fields are filled only when the host is the
    employer's own site: an ATS or job-board domain would make every email from that
    ATS match this one company.
    """
    url = raw.strip()
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname or len(url) > 1000:
        return None, None, None
    domain = registrable_domain(parts.hostname)
    if is_ats(parts.hostname) or domain in JOB_SITE_DOMAINS:
        return url, None, None
    return url, f"{parts.scheme}://{parts.hostname}", domain


def notes_from_row(row: dict[str, str | None]) -> str | None:
    """Salary, sponsorship and OA result as a short block, or None if the row has none."""
    lines = []
    salary = _normalize(row.get("Salary"))
    if salary:
        lines.append(f"Salary: {salary}")
    sponsorship = _normalize(row.get("Needs Sponsorship"))
    if sponsorship.casefold() in ("yes", "no"):
        lines.append(f"Needs sponsorship: {sponsorship.capitalize()}")
    oa = _normalize(row.get("OA"))
    if oa:
        lines.append(f"Online assessment: {oa}")
    return "From Notion:\n" + "\n".join(lines) if lines else None


def details_from_row(row: dict[str, str | None]) -> RowDetails:
    job_url, website, domain = parse_website(row.get("Website") or "")
    region = _normalize(row.get("Region"))
    remote = region.casefold() == "remote"
    location = None if remote or region.casefold() in _EMPTY_REGIONS or not region else region
    raw_source = _normalize(row.get("Source")).casefold()
    return RowDetails(
        job_url=job_url,
        source=SOURCE_MAP.get(raw_source, ApplicationSource.OTHER),
        company_website=website,
        company_domain=domain,
        location=location[:200] if location else None,
        remote=remote,
        notes=notes_from_row(row),
    )


def fill_company(company: Company, details: RowDetails) -> None:
    """Set the company's website and domain from the row, only where they are empty."""
    if details.company_domain and not company.domain:
        company.domain = details.company_domain
    if details.company_website and not company.website:
        company.website = details.company_website


def fill_application(application: Application, details: RowDetails) -> bool:
    """Set empty application fields from the row. True if anything changed.

    `remote` is a plain bool with no "unknown", so it is only ever switched on, never off.
    `source` counts as empty while it is OTHER ("unknown"), so a newly understood value in
    the export (e.g. "Jobright") replaces it; a source you chose stays.
    """
    changed = False
    if details.job_url and not application.job_url:
        application.job_url = details.job_url
        changed = True
    if details.location and not application.location:
        application.location = details.location
        changed = True
    if details.remote and not application.remote:
        application.remote = True
        changed = True
    if details.notes and not application.notes:
        application.notes = details.notes
        changed = True
    if application.source == ApplicationSource.OTHER and details.source != ApplicationSource.OTHER:
        application.source = details.source
        changed = True
    return changed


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


def _find_company(db: Session, user_id: int, name: str) -> Company | None:
    stmt = select(Company).where(
        Company.user_id == user_id, func.lower(Company.name) == name.lower()
    )
    return db.scalars(stmt).first()


def _existing_application(
    db: Session, company: Company, position: str, applied_at: date
) -> Application | None:
    stmt = select(Application).where(
        Application.company_id == company.id,
        func.lower(Application.position) == position.lower(),
        Application.applied_at == applied_at,
    )
    return db.scalars(stmt.order_by(Application.id).limit(1)).first()


def import_csv(db: Session, csv_path: Path, user_id: int, dry_run: bool = False) -> ImportReport:
    """Import the CSV file at `csv_path` (the command line's entry point); see import_rows."""
    # utf-8-sig: Notion exports start with a byte-order mark that would otherwise end up in
    # the first column name ("\ufeffCompany").
    with csv_path.open(newline="", encoding="utf-8-sig") as handle:
        return import_rows(db, handle, user_id, dry_run=dry_run, source=str(csv_path))


def import_rows(
    db: Session, handle: TextIO, user_id: int, dry_run: bool = False, source: str = "The file"
) -> ImportReport:
    """Import rows from an open CSV text stream and return a report of what happened.

    Shared by the command line (import_csv) and the upload endpoint (POST /import/notion).
    Commits on success. With `dry_run`, rolls back instead, so the database is unchanged.
    Raises MissingColumnsError if a required column is missing; `source` names the file in
    that message.
    """
    report = ImportReport()
    reader = csv.DictReader(handle)
    header = [_normalize(name) for name in reader.fieldnames or []]
    missing = [column for column in REQUIRED_COLUMNS if column not in header]
    if missing:
        raise MissingColumnsError(
            f"{source} is missing column(s): {', '.join(missing)}. "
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
        company = companies.get(key) or _find_company(db, user_id, company_name)
        if company is None:
            company = Company(name=company_name, user_id=user_id)
            db.add(company)
            db.flush()  # assigns company.id for the duplicate check below
            report.companies_created += 1
        companies[key] = company
        details = details_from_row(row)
        fill_company(company, details)

        existing = _existing_application(db, company, position, applied_at)
        if existing is not None:
            report.duplicates += 1
            report.filled += fill_application(existing, details)
            continue

        applied_dt = applied_moment(applied_at)
        application = Application(
            user_id=user_id,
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
        fill_application(application, details)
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
        "--email",
        help="Import into this account (created if missing). Default: the owner, ADMIN_EMAIL.",
    )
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
    from app.config import settings
    from app.db import SessionLocal
    from app.services.magic_link import get_or_create_user, get_owner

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
        user = get_or_create_user(db, args.email) if args.email else get_owner(db, settings)
        report = import_csv(db, args.csv_path, user.id, dry_run=args.dry_run)
    except MissingColumnsError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    finally:
        db.close()
    print(report.summary(dry_run=args.dry_run))
    return 0


if __name__ == "__main__":
    sys.exit(main())

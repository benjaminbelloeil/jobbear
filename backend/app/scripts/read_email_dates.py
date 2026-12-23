"""Put the dates in emails stored before the calendar existed on it.

Usage:
    cd backend && uv run python -m app.scripts.read_email_dates [--dry-run]

Reads the saved text of every email that belongs to an application, oldest first, with the same
rules as the sync (services.calendar.add_dates). Emails that already gave a date are skipped, so
running it twice is safe. It never calls the AI and never changes a status.

Their calendar invites can't be read: those files were dropped when the emails arrived.
"""

import argparse
import sys

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import CalendarEvent, Email
from app.services.calendar import add_dates


def read_email_dates(db: Session, dry_run: bool = False) -> int:
    """How many dates were added."""

    def count() -> int:
        return db.scalar(select(func.count()).select_from(CalendarEvent)) or 0

    before = count()
    emails = select(Email).where(Email.application_id.is_not(None))
    for email in db.scalars(emails.order_by(Email.received_at, Email.id)).all():
        add_dates(db, email)
    added = count() - before
    if dry_run:
        db.rollback()
    else:
        db.commit()
    return added


def main(argv: list[str] | None = None) -> int:
    from app.db import SessionLocal

    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("--dry-run", action="store_true", help="Report only; change nothing.")
    args = parser.parse_args(argv)
    with SessionLocal() as db:
        added = read_email_dates(db, dry_run=args.dry_run)
    print(f"{'Would add' if args.dry_run else 'Added'} {added} date(s) from stored emails.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

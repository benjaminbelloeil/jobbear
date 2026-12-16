"""Re-run matching on stored emails after the matching rules improve. Links only.

Usage:
    cd backend && uv run python -m app.scripts.rematch_emails [--dry-run]

For every email nobody has reviewed yet and that has no application, try match_email
again and link it if it matches now. Also rebuilds every snippet from the stored body, so
snippets made before a snippet fix get the fix.

It never changes an application's status and never re-classifies: these emails may be
months old, and an old "interview" email must not move an application along today. The
emails were already processed; this only fills in the link the old rules missed. After
linking, review_queue.is_settled decides whether each one still needs you.

It also re-dates email-driven status events that were stamped with the sync's time
instead of the email's (before change_status took occurred_at): their occurred_at becomes
the email's received_at. Statuses themselves don't change.
"""

import argparse
import sys
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations.matching import match_email
from app.models import Email, EventSource, StatusEvent
from app.services.email_intake import make_snippet


@dataclass
class RematchReport:
    linked: int = 0
    snippets_cleaned: int = 0
    events_redated: int = 0


def rematch_emails(db: Session, dry_run: bool = False) -> RematchReport:
    report = RematchReport()
    for email in db.scalars(select(Email).order_by(Email.received_at, Email.id)):
        if email.body_text:
            snippet = make_snippet(email.body_text)
            if snippet != email.snippet:
                email.snippet = snippet
                report.snippets_cleaned += 1
        if email.reviewed_at is None and email.application_id is None:
            application = match_email(db, email)
            if application is not None:
                email.application = application
                report.linked += 1
    rows = db.execute(
        select(StatusEvent, Email.received_at)
        .join(Email, Email.id == StatusEvent.email_id)
        .where(StatusEvent.source == EventSource.EMAIL)
    ).all()
    for event, received in rows:
        if event.occurred_at != received:
            event.occurred_at = received
            report.events_redated += 1
    if dry_run:
        db.rollback()
    else:
        db.commit()
    return report


def main(argv: list[str] | None = None) -> int:
    from app.db import SessionLocal

    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("--dry-run", action="store_true", help="Report only; change nothing.")
    args = parser.parse_args(argv)
    with SessionLocal() as db:
        report = rematch_emails(db, dry_run=args.dry_run)
    verb = "Would link" if args.dry_run else "Linked"
    print(
        f"{verb} {report.linked} email(s); {report.snippets_cleaned} snippet(s) cleaned; "
        f"{report.events_redated} email event(s) re-dated."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())

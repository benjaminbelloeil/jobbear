"""File the "your application is incomplete" emails that wait in the Inbox by their job number.

Usage:
    cd backend && uv run python -m app.scripts.file_unfinished [--dry-run] [--user-id ID]

For emails read before the sync knew job numbers (services.job_numbers). Each one goes to the
application with its number, or takes its job out of the application it was folded into, and that
application's next step becomes "finish it". One that was put on another job is unlinked, so the
Inbox asks again. Only emails nobody has decided on are touched. Prints one line per email,
with ids only. Safe to run twice; no AI calls.
"""

import argparse
import sys
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations.classifier import status_for_classification
from app.models import Email
from app.services.calendar import add_dates
from app.services.email_applications import is_unfinished, known_sender, note_finishing
from app.services.job_numbers import is_another_job, job_number
from app.services.review_queue import is_history
from app.services.same_application import application_by_number, split_off


@dataclass
class Filed:
    linked: int = 0
    added: int = 0
    unlinked: int = 0
    lines: list[str] = field(default_factory=list)


def file_unfinished(db: Session, dry_run: bool = False, user_id: int | None = None) -> Filed:
    filed = Filed()
    query = select(Email).where(Email.reviewed_at.is_(None), Email.processed_at.is_not(None))
    if user_id is not None:
        query = query.where(Email.user_id == user_id)
    for email in db.scalars(query.order_by(Email.received_at, Email.id)).all():
        label = email.classification
        if not is_unfinished(email) or label is None or status_for_classification(label):
            continue
        about = f"user {email.user_id}, email {email.id}, job {job_number(email)}"
        if email.application is not None:
            if not is_another_job(email, email.application):
                continue
            filed.lines.append(f"{about}: taken off application {email.application_id}")
            email.application = None
            filed.unlinked += 1
        application = application_by_number(db, email)
        if application is not None:
            filed.linked += 1
        else:
            application = split_off(db, email, email.position_guess)
            if application is None:
                filed.lines.append(f"{about}: still a question for the Inbox")
                continue
            filed.added += 1
        email.application = application
        add_dates(db, email)
        if known_sender(email, application) and not is_history(email, application):
            note_finishing(email, application, received=False)
        db.flush()
        filed.lines.append(f"{about}: on application {application.id}, {application.next_action}")
    if dry_run:
        db.rollback()
    else:
        db.commit()
    return filed


def main(argv: list[str] | None = None) -> int:
    from app.db import SessionLocal

    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("--dry-run", action="store_true", help="Report only; change nothing.")
    parser.add_argument("--user-id", type=int, help="Only this account. Default: all of them.")
    args = parser.parse_args(argv)
    with SessionLocal() as db:
        filed = file_unfinished(db, dry_run=args.dry_run, user_id=args.user_id)
    print(*filed.lines, sep="\n")
    would = "Would have: " if args.dry_run else ""
    print(
        f"{would}{filed.linked} linked by number, {filed.added} given their own application, "
        f"{filed.unlinked} taken off another job."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())

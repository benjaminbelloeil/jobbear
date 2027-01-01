"""File the "your application is incomplete" emails that already wait in the Inbox.

link_reminders: the sync calls it when a job is confirmed, for the reminders that came while
JobBear didn't have the application yet.

file_unfinished: for emails read before the sync knew job numbers (job_numbers). Each one goes to
the application with its number, or takes its job out of the application it was folded into, and
that application's next step becomes "finish it". One that was put on another job is unlinked, so
the Inbox asks again. Only emails nobody has decided on are touched.
"""

from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.integrations.classifier import status_for_classification
from app.models import Application, Email, EmailClassification, NextAction
from app.services.calendar import add_dates
from app.services.email_applications import is_unfinished, known_sender, note_finishing
from app.services.job_numbers import is_another_job, job_number
from app.services.review_queue import is_history
from app.services.same_application import application_by_number, split_off, waiting_reminders
from app.services.status_rules import set_finished
from app.services.user_settings import effective_threshold


@dataclass
class Filed:
    linked: int = 0
    added: int = 0
    unlinked: int = 0
    lines: list[str] = field(default_factory=list)


def file_unfinished(db: Session, dry_run: bool = False, user_id: int | None = None) -> Filed:
    """File them, for one account or for all. Commits, unless it is a dry run."""
    filed = Filed()
    query = select(Email).where(Email.reviewed_at.is_(None), Email.processed_at.is_not(None))
    if user_id is not None:
        query = query.where(Email.user_id == user_id)
    for email in db.scalars(query.order_by(Email.received_at, Email.id)).all():
        label = email.classification
        if not is_unfinished(email) or label is None or status_for_classification(label):
            continue
        about = f"user {email.user_id}, email {email.id}, job {job_number(email)}"
        wrong = email.application
        if wrong is not None:
            if not is_another_job(email, wrong):
                continue
            about += f", taken off application {wrong.id}"
            email.application = None
            _forget_unfinished(wrong)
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
            _note_unfinished(db, email, application)
        db.flush()
        filed.lines.append(f"{about}: on application {application.id}, {application.next_action}")
    if dry_run:
        db.rollback()
    else:
        db.commit()
    return filed


def link_reminders(db: Session, confirmation: Email, application: Application) -> None:
    """Link the reminders about this job that wait in the Inbox, so it stops asking. No commit.

    "Finish it" stays the next step only if the confirmation doesn't answer them (_note_unfinished).
    """
    for found in waiting_reminders(db, confirmation, application):
        reminder = _lock_if_waiting(db, found)
        if reminder is None or not known_sender(reminder, application):
            continue
        reminder.application = application
        if not is_history(reminder, application):
            _note_unfinished(db, reminder, application)
        if application.next_action == NextAction.FINISH_APPLICATION:
            add_dates(db, reminder)  # a deadline for something already sent is only noise


def _lock_if_waiting(db: Session, email: Email) -> Email | None:
    """Lock the email's row until the commit, or None if the user answered it in the meantime.

    The Inbox locks the row too (review_queue._get_open_email). If it holds the lock, the user is
    answering right now, so skip the email: waiting could deadlock, as both also write the
    application.
    """
    return db.scalar(
        select(Email)
        .where(Email.id == email.id, Email.reviewed_at.is_(None), Email.application_id.is_(None))
        .with_for_update(skip_locked=True)
        .execution_options(populate_existing=True)
    )


def _forget_unfinished(application: Application) -> None:
    """Another job's email set "finish it" here. Drop the step, unless an email about this job
    asks for it too."""
    if not any(
        is_unfinished(email) and not is_another_job(email, application)
        for email in application.emails
    ):
        set_finished(application, True)


def _note_unfinished(db: Session, email: Email, application: Application) -> None:
    """Make "finish it" the next step, unless a later email confirmed the application.

    The sync reads emails in order, so a confirmation clears the step. Here the older email comes
    last, so the confirmations after it are gone through again.
    """
    before = application.next_action
    note_finishing(email, application, received=False)
    threshold = effective_threshold(db, settings, email.user_id)
    for later in application.emails:
        if (
            later.received_at > email.received_at
            and later.classification == EmailClassification.CONFIRMATION
            and (later.confidence or 0) >= threshold
            and not is_unfinished(later)
            and known_sender(later, application)
            and not is_another_job(later, application)
        ):
            note_finishing(later, application, received=True)
    if NextAction.FINISH_APPLICATION not in (before, application.next_action):
        application.next_action = before  # a step the user picked stays

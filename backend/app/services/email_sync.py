"""The email pipeline, one pass: stored email -> match -> classify -> status update.

Intake is forwarding (4.3), so nothing is fetched here: the emails are already in the
`emails` table. A pass picks up every email that has not been processed or reviewed yet
(of one account or of all of them, see sync_emails), oldest first, and for each one:

    1. Match it to an application (4.4). An email that is already linked keeps its link.
       A reply to an email sent from JobBear goes to that one's application (services.replies).
    2. Classify it (4.2) and store `classification`, `confidence` and the guesses. A sure
       confirmation of an application nobody typed in adds it (services.email_applications).
    3. If it matched, `should_auto_update` is true, the sender is a known one
       (email_applications.known_sender) and the transition is allowed, apply
       the status with `change_status(..., EventSource.EMAIL)` and link the event to the
       email (`event.email_id`). An invalid transition is not an error: the email is left
       for the review queue, where a human decides.
       An email that says the application isn't finished sets that as its next step instead
       (email_applications.note_finishing), and the confirmation of a job also files the
       reminders about it that wait in the Inbox (unfinished_emails.link_reminders).
       One that says the test or interview is done hands the next step to the company
       (email_applications.note_done).
    4. Put the interview times and deadlines in it on the calendar (services.calendar).
    5. Set `processed_at`.

Commits: one per email. A crash halfway through keeps the emails already done, and a
retry never re-applies a status for them (they are no longer `processed_at IS NULL`).

Failures (the classifier's API did not answer, or anything else that raises for one
email): roll that email back, leave it unprocessed so the next pass retries it, log the
error without the body, and move on to the next email, so one bad email can't block the
others. After MAX_CONSECUTIVE_FAILURES failures in a row the pass stops: by then the
provider is down or the key is wrong, and calling it for every remaining email would
only burn rate limit.

Daily limit (settings.ai_daily_limit_per_user): once the AI has sorted that many of an
account's emails in the last 24 hours, the rest are skipped, not failed. They stay
unprocessed, so they show in the review queue (which lists emails with no confidence yet)
where the user can decide by hand, and a later pass sorts the ones still waiting.

"Needs review" mirrors the review queue (4.5): no application, or a confidence below the
threshold, or a confident label that changed nothing (the rules refuse it, or an unknown sender).
An application that was started but not sent (email_applications.is_unfinished) always is, unless
the job's number says which one it is: then "finish it" is that application's next step.
"""

import logging
from collections import Counter
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.integrations.classifier import (
    ClassificationResult,
    Classifier,
    should_auto_update,
    status_for_classification,
)
from app.integrations.matching import match_email
from app.models import Application, Email, EmailClassification, EventSource, User
from app.schemas.email import EmailSyncResult
from app.services.billing import email_access_clause
from app.services.calendar import add_dates
from app.services.email_applications import (
    application_by_done_step,
    find_or_add,
    is_unfinished,
    known_sender,
    news_not_read,
    note_done,
    note_finishing,
    posting_link,
)
from app.services.email_intake import ai_text
from app.services.job_numbers import is_another_job
from app.services.postings import save_posting
from app.services.replies import application_answered
from app.services.review_queue import is_history, is_settled
from app.services.same_application import (
    application_by_link,
    application_by_number,
    split_off,
)
from app.services.status_rules import InvalidTransitionError, change_status
from app.services.unfinished_emails import link_reminders
from app.services.user_settings import chosen_thresholds

logger = logging.getLogger(__name__)

MAX_CONSECUTIVE_FAILURES = 3
# The prompt's own number for "guessing between labels".
GUESSING = 0.5
NOTHING_TO_CHANGE = (EmailClassification.CONFIRMATION, EmailClassification.OTHER)
AI_LIMIT_WINDOW = timedelta(hours=24)


def pending_emails(
    db: Session, now: datetime | None = None, *, user_id: int | None = None
) -> list[Email]:
    """Emails stored but not processed yet, oldest first: one account's, or everyone's.

    Emails a human already reviewed are skipped even if the sync never saw them: the
    human's decision wins and the sync must not undo it.

    So are emails of accounts without a running trial or pass (6.8f): they stay stored and
    pending, and the first sync after a pass is bought or resumed classifies them. Nothing is lost,
    and the AI is never paid for an account that isn't paying.
    """
    query = (
        select(Email)
        .join(User, User.id == Email.user_id)
        .where(
            Email.processed_at.is_(None),
            Email.reviewed_at.is_(None),
            email_access_clause(settings, now or datetime.now(UTC)),
        )
        .order_by(Email.received_at, Email.id)
    )
    if user_id is not None:
        query = query.where(Email.user_id == user_id)
    return list(db.scalars(query))


def ai_used(db: Session, now: datetime) -> Counter[int]:
    """How many emails the AI sorted per account (user id) in the last 24 hours.

    Counted from `processed_at`, which is set exactly when a classification is stored, so
    there is no second counter to keep in step. A rolling window rather than a calendar day:
    nobody gets two days' worth of calls around midnight.
    """
    rows = db.execute(
        select(Email.user_id, func.count())
        .where(Email.processed_at > now - AI_LIMIT_WINDOW)
        .group_by(Email.user_id)
    )
    return Counter({user_id: count for user_id, count in rows})


def _apply_status(
    db: Session, email: Email, application: Application, result: ClassificationResult
) -> bool:
    """Apply the status the label implies. True if applied, False if the rules refuse it."""
    to_status = status_for_classification(result.classification)
    if to_status is None:  # should_auto_update already excludes this; narrows the type
        return False
    try:
        # Stamped with the email's time, not the sync's: see change_status.
        event = change_status(
            db, application, to_status, EventSource.EMAIL, occurred_at=email.received_at
        )
    except InvalidTransitionError:
        logger.info(
            "Email %s: %s -> %s not allowed, left for review",
            email.id,
            application.status,
            to_status,
        )
        return False
    event.email_id = email.id
    return True


def process_email(
    db: Session, email: Email, classify: Classifier, *, threshold: float, now: datetime
) -> tuple[bool, bool, bool]:
    """Run one email through the pipeline. Returns (matched, auto_updated, created). No commit.

    The classifier runs before anything is written, so if it raises, the email row is
    untouched and the rollback has nothing of ours to undo.
    """
    numbered = None if email.application else application_by_number(db, email)
    matched = email.application or numbered or application_answered(db, email)
    if matched is None:
        matched = match_email(db, email)
        if matched is not None and is_another_job(email, matched):
            matched = None
    text = ai_text(email, full=settings.ai_reads_full_email)
    result = classify(email.subject, text)
    if result.classification in NOTHING_TO_CHANGE and (
        news_not_read(email, text) or is_unfinished(email)
    ):
        # Always below the threshold, whatever the user chose: this one must be asked about.
        result = result.model_copy(update={"confidence": min(GUESSING, threshold / 2)})
    # The same job under another company's name, unless the name already found an application.
    elsewhere = None if matched else application_by_link(db, email, result.position_guess)
    application, created = numbered or elsewhere, False
    unlinked = application is None and email.application is None  # linked before: never move it
    if unlinked and result.classification in NOTHING_TO_CHANGE:
        application = split_off(db, email, result.position_guess)
        created = application is not None
    if application is None:
        application, created = find_or_add(db, email, matched, result, threshold)
    if application is None and result.classification in NOTHING_TO_CHANGE:
        application = application_by_done_step(db, email)

    email.application = application
    email.classification = result.classification
    email.confidence = result.confidence
    email.company_guess = result.company_guess
    email.position_guess = result.position_guess
    email.location_guess = result.location_guess

    add_dates(db, email)

    # Also for a job the user added before: its confirmation says more about where it is posted.
    sure = result.confidence >= threshold
    if application is not None and (
        created or (sure and result.classification == EmailClassification.CONFIRMATION)
    ):
        application.job_url = application.job_url or posting_link(email.links)
        save_posting(application, now)

    auto_updated = False
    if (
        application is not None
        and should_auto_update(result, threshold)
        and not is_history(email, application)
        and known_sender(email, application)
    ):
        auto_updated = _apply_status(db, email, application, result)

    if (
        application is not None
        and not is_history(email, application)
        and known_sender(email, application)
    ):
        received = sure and result.classification == EmailClassification.CONFIRMATION
        note_finishing(email, application, received=received)
        if sure and result.classification in NOTHING_TO_CHANGE:
            note_done(db, email, application)
        if received:
            link_reminders(db, email, application)

    email.processed_at = now
    return application is not None, auto_updated, created


def needs_review(email: Email, *, auto_updated: bool, threshold: float) -> bool:
    """True if a processed email should wait for a human (see the module docstring).

    Settled without a human: an applied status, or a matched CONFIRMATION/OTHER the model
    was sure about (there is nothing to change).
    """
    if auto_updated:
        return False
    # Same rule as the inbox itself, so the count and the inbox agree.
    if is_settled(email, threshold):
        return False
    if email.application_id is None or email.confidence is None:
        return True
    if email.confidence < threshold:
        return True
    # Confident and matched but not applied: either the label implies no status
    # (settled) or the transition was refused (a human decides).
    return email.classification is not None and (
        status_for_classification(email.classification) is not None
    )


def sync_emails(
    db: Session,
    classify: Classifier,
    *,
    threshold: float,
    now: datetime,
    user_id: int | None = None,
) -> EmailSyncResult:
    """Process the pending emails (see the module docstring) and return the counts.

    With `user_id`, only that account's emails (the "Sync now" button); without it,
    everyone's (the scheduled job).

    `threshold` is the server default; a user who chose their own in Settings gets theirs.
    """
    result = EmailSyncResult()
    thresholds = chosen_thresholds(db)  # one query for the whole pass, not one per email
    consecutive_failures = 0
    limit = settings.ai_daily_limit_per_user
    used = ai_used(db, now) if limit else Counter[int]()

    for email in pending_emails(db, now, user_id=user_id):
        email_id = email.id  # read now: a rollback expires the object
        if limit and used[email.user_id] >= limit:
            result.over_limit += 1
            continue
        used[email.user_id] += 1  # before the call: one that fails may still be billed
        sure = thresholds.get(email.user_id, threshold)
        try:
            matched, auto_updated, created = process_email(
                db, email, classify, threshold=sure, now=now
            )
            db.commit()
        except Exception:
            # Broad on purpose: whatever went wrong, this email must stay unprocessed
            # and the others must still run. The traceback names the cause; the email
            # body is never logged.
            db.rollback()
            logger.exception("Email sync failed for email %s; will retry next run", email_id)
            result.errors += 1
            consecutive_failures += 1
            if consecutive_failures >= MAX_CONSECUTIVE_FAILURES:
                logger.error("Email sync stopped after %d failures in a row", consecutive_failures)
                result.stopped_early = True
                break
            continue

        consecutive_failures = 0
        result.processed += 1
        result.matched += matched
        result.created += created
        result.auto_updated += auto_updated
        result.needs_review += needs_review(email, auto_updated=auto_updated, threshold=sure)

    logger.info(
        "Email sync: %d processed, %d added, %d auto-updated, %d for review, %d errors, "
        "%d over the daily limit",
        result.processed,
        result.created,
        result.auto_updated,
        result.needs_review,
        result.errors,
        result.over_limit,
    )
    return result

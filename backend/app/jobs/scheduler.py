"""APScheduler setup for the in-process background jobs.

Jobs:
    - email_sync: every settings.gmail_sync_interval_minutes. Match and classify the stored,
      unprocessed emails and apply confident status changes (source=EMAIL); see
      services.email_sync. When settings.gmail_enabled, new emails are first fetched from
      Gmail (read-only, services.gmail_sync); forwarded emails are already stored.
    - ghosting: once a day. Calls services.ghosting.mark_ghosted.
    - missing_postings: every 6 hours. Looks again for the job descriptions that were not found
      when the email arrived (services.postings.find_missing).
    - renewal_reminders: every hour, only with BILLING_ENABLED. Emails people a week before
      automatic renewal charges them (services.renewal_reminders).
    - backup: every hour, only with the BACKUP_* settings. Stores one encrypted copy of the
      database per day; the other runs find it there and do nothing (services.backup).

One more is added on demand: sort_soon() runs a pass a few seconds after a forwarded email
arrives, so nobody waits for the interval.

Each job opens its own session with SessionLocal() (not get_db: there is no request)
and must close it. Enabled only when settings.scheduler_enabled is true (see main.py
lifespan).

The scheduled sync covers every account; POST /emails/sync (the "Sync now" button) covers
only the account that clicked. Both go through run_email_sync, which holds `_sync_lock`
while it works, so there is one sync at a time.
"""

import logging
import threading
from datetime import UTC, datetime, timedelta

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.date import DateTrigger
from apscheduler.triggers.interval import IntervalTrigger
from sqlalchemy.orm import Session

from app.config import settings
from app.db import SessionLocal
from app.integrations.backup_store import S3BackupStore
from app.integrations.classifier import Classifier, make_classifier
from app.integrations.gmail_client import (
    GmailNotConnectedError,
    build_gmail_service,
    load_credentials,
)
from app.integrations.mailer import EmailNotSentError, send_backup_alert
from app.models import SyncRun, User
from app.schemas.email import EmailSyncResult
from app.services.ai_usage import metered
from app.services.backup import backup_key, backups_enabled, take_backup
from app.services.email_sync import sync_emails
from app.services.ghosting import mark_ghosted
from app.services.gmail_sync import default_gmail_query, fetch_gmail
from app.services.magic_link import get_owner, owner_email
from app.services.postings import find_missing
from app.services.renewal_reminders import send_renewal_reminders

logger = logging.getLogger(__name__)

# Stable ids: they name the jobs in logs, and replace_existing=True uses them to swap a job
# instead of adding a second copy if create_scheduler's jobs are ever added again.
EMAIL_SYNC_JOB_ID = "email_sync"
GHOSTING_JOB_ID = "ghosting"
MISSING_POSTINGS_JOB_ID = "missing_postings"
RENEWAL_REMINDERS_JOB_ID = "renewal_reminders"
BACKUP_JOB_ID = "backup"
NEW_EMAIL_JOB_ID = "new_email"

# Ghosting runs once a day at this UTC hour. 06:00 UTC is early morning in Europe and the
# middle of the night in the Americas, so the dashboard is fresh before the user opens it.
GHOSTING_HOUR_UTC = 6

# How late (in seconds) a run may start and still count, e.g. after the laptop slept or a
# long sync held the thread. Past this, APScheduler skips that run instead of firing it
# late. A daily job gets a wide window: missing a day's ghosting is worse than running late.
EMAIL_SYNC_MISFIRE_GRACE_SECONDS = 5 * 60
GHOSTING_MISFIRE_GRACE_SECONDS = 6 * 60 * 60
MISSING_POSTINGS_MISFIRE_GRACE_SECONDS = 60 * 60
RENEWAL_REMINDERS_MISFIRE_GRACE_SECONDS = 30 * 60
BACKUP_MISFIRE_GRACE_SECONDS = 30 * 60

# A clock time, not "an hour after start": a server redeployed often would never get there.
BACKUP_MINUTE = 17
MISSING_POSTINGS_MINUTE = 40

# How long the scheduled sync waits for a running "Sync now" before giving up its turn. A
# click covers one account, so skipping at once would leave everyone else's email waiting
# for the next interval. Short, so a stuck sync can't hold up a restart for long.
SCHEDULED_SYNC_WAIT_SECONDS = 60

# How long after an email arrives it is sorted. Emails that arrive together share one pass.
NEW_EMAIL_DELAY = timedelta(seconds=3)

# The running scheduler, set by main.py's lifespan. None when jobs are off (and in tests).
active_scheduler: BackgroundScheduler | None = None

# Held for the whole of one email sync. Shared by the scheduled job and POST /emails/sync.
_sync_lock = threading.Lock()


class SyncAlreadyRunningError(Exception):
    """Raised by run_email_sync when another sync holds the lock. Nothing was done."""


def record_sync_run(db: Session, result: EmailSyncResult, now: datetime) -> None:
    """Save the pass's counts for the status page. A failure here must not fail the sync:
    the emails are already processed and committed."""
    try:
        fields = result.model_dump(exclude={"over_limit", "created"})  # logged, not stored
        fields["fetch_error"] = (result.fetch_error or "")[:500] or None
        # Now, not the pass's start time: a long sync must not look older than it is.
        db.add(SyncRun(finished_at=datetime.now(UTC), **fields))
        db.commit()
    except Exception:
        db.rollback()
        logger.exception("Could not record the sync run; the sync itself succeeded")


def fetch_gmail_now(db: Session, now: datetime) -> tuple[int, str | None]:
    """Fetch new Gmail messages if Gmail is on. Returns (stored, error message or None).

    A failed fetch (expired login, Google down) must not stop the stored emails from being
    processed, so it is caught here and reported in the result instead of raised. The
    message is ours or the exception's class name, never email content.
    """
    if not settings.gmail_enabled:
        return 0, None
    try:
        credentials = load_credentials(
            settings.google_client_secrets_path, settings.google_token_path
        )
        owner = get_owner(db, settings)
        result = fetch_gmail(
            db,
            build_gmail_service(credentials),
            user_id=owner.id,
            now=now,
            query=settings.gmail_query or default_gmail_query(),
            initial_lookback_days=settings.gmail_initial_lookback_days,
            max_messages=settings.gmail_max_messages_per_sync,
        )
    except GmailNotConnectedError as e:
        logger.warning("Gmail fetch skipped: %s", e)
        return 0, str(e)
    except Exception as e:
        db.rollback()
        logger.exception("Gmail fetch failed; stored emails are still processed")
        return 0, f"Gmail fetch failed ({type(e).__name__}); see the server log."
    return result.fetched, None


def run_email_sync(
    classify: Classifier | None = None,
    now: datetime | None = None,
    *,
    user: User | None = None,
    stored_only: bool = False,
    wait_seconds: float = 0,
) -> EmailSyncResult:
    """One email sync pass. Called by the scheduled job and by POST /emails/sync (5.3).

    `user` is who pressed "Sync now": only their emails are processed and counted. Without
    it (the scheduled job) the pass covers every account. Two parts belong to the server,
    not to a customer, so a customer's click leaves them out: the Gmail fetch (the login is
    the owner's), and the SyncRun row behind the status page's "Last sync" (a customer's
    click would hide a schedule that has stopped).

    `stored_only` is the pass after an email arrives: every account, but without those two
    server parts, since nothing was scheduled.

    Only one sync runs at a time. The button and the scheduler (or two quick clicks) could
    otherwise pick up the same unprocessed emails, classify them twice (paying the AI twice)
    and race to change the same application's status. So the pass holds `_sync_lock`, a
    module-level `threading.Lock`. If it's already held, this waits up to `wait_seconds`,
    then raises SyncAlreadyRunningError. The endpoint doesn't wait and answers 409 at once;
    the scheduled job waits a little (SCHEDULED_SYNC_WAIT_SECONDS), then skips quietly.

    Limit: a threading.Lock lives in one process. With two uvicorn workers (or two app
    instances) each process has its own lock and its own scheduler, so two syncs could
    run at once. JobBear runs one process, so that's fine today. Going multi-process
    would mean a Postgres advisory lock (`pg_try_advisory_lock`), which every process
    sees, and running the scheduler in only one of them.

    `classify` and `now` exist for tests (a fake classifier, a fixed clock); the scheduler
    passes neither. The real classifier is built here, per run, so a missing API key fails
    this run loudly (ClassifierConfigError) instead of at app startup.
    """
    if not _sync_lock.acquire(timeout=wait_seconds):
        raise SyncAlreadyRunningError("An email sync is already running.")
    try:
        if classify is None:
            classify = metered(make_classifier(settings), SessionLocal)
        now = now or datetime.now(UTC)
        for_server = not stored_only and (user is None or user.email == owner_email(settings))
        with SessionLocal() as db:
            fetched, fetch_error = fetch_gmail_now(db, now) if for_server else (0, None)
            result = sync_emails(
                db,
                classify,
                threshold=settings.classifier_confidence_threshold,
                now=now,
                user_id=user.id if user else None,
            )
            result.fetched = fetched
            result.fetch_error = fetch_error
            if for_server:
                record_sync_run(db, result, now)
        return result
    finally:
        # `finally` runs on success and on any exception, so a failed sync never leaves
        # the lock held (which would make every later sync answer 409 until a restart).
        _sync_lock.release()


def run_ghosting() -> int:
    """One ghosting pass. Returns the number of applications ghosted."""
    with SessionLocal() as db:
        return mark_ghosted(
            db, now=datetime.now(UTC), ghosted_after_days=settings.ghosted_after_days
        )


def scheduled_email_sync() -> None:
    """The scheduler's email sync job: run_email_sync, with every error logged and swallowed.

    An exception escaping a job doesn't stop APScheduler, but it only gets a generic log
    line, and the next run happens anyway. Catching here gives one clear message per case.
    Never email text in the log: the traceback names the error, and the engine is built
    with hide_parameters=True (app/db.py) so a database error doesn't print row values.
    """
    try:
        run_email_sync(wait_seconds=SCHEDULED_SYNC_WAIT_SECONDS)
    except SyncAlreadyRunningError:
        logger.info("Scheduled email sync skipped: a sync is already running")
    except Exception:
        logger.exception("Scheduled email sync failed; the next run will retry")


def sort_new_email() -> None:
    """The pass sort_soon() asked for, with every error logged and swallowed."""
    try:
        run_email_sync(stored_only=True, wait_seconds=SCHEDULED_SYNC_WAIT_SECONDS)
    except SyncAlreadyRunningError:
        logger.info("New email left for the next scheduled sync: a sync is already running")
    except Exception:
        logger.exception("Sorting new email failed; the next scheduled sync will retry")


def sort_soon() -> None:
    """Sort the email that just arrived in a few seconds, in the background.

    Not inside the request: the AI can take seconds, and the Email Worker would bounce the
    email if the API were slow to answer. One job id, replaced each time, so ten emails at
    once mean one pass, not ten threads waiting for the lock.

    max_instances=2: an email that arrives during a pass was not in its list, so a second
    pass has to be allowed to queue behind it.
    """
    if active_scheduler is None:
        return
    active_scheduler.add_job(
        sort_new_email,
        trigger=DateTrigger(run_date=datetime.now(UTC) + NEW_EMAIL_DELAY),
        id=NEW_EMAIL_JOB_ID,
        name="Sort new email",
        replace_existing=True,
        max_instances=2,
        misfire_grace_time=EMAIL_SYNC_MISFIRE_GRACE_SECONDS,
    )


def scheduled_ghosting() -> None:
    """The scheduler's ghosting job: run_ghosting, with every error logged and swallowed."""
    try:
        ghosted = run_ghosting()
    except Exception:
        logger.exception("Scheduled ghosting failed; the next run will retry")
        return
    logger.info("Ghosting: %d application(s) marked ghosted", ghosted)


def scheduled_missing_postings() -> None:
    """The scheduler's job description job, with every error logged and swallowed."""
    try:
        with SessionLocal() as db:
            found = find_missing(db, datetime.now(UTC))
    except Exception:
        logger.exception("Looking for missing postings failed; the next run will retry")
        return
    logger.info("Missing postings: %d found", found)


def scheduled_renewal_reminders() -> None:
    """The scheduler's reminder job, with every error logged and swallowed."""
    try:
        with SessionLocal() as db:
            sent = send_renewal_reminders(db, settings, datetime.now(UTC))
    except Exception:
        logger.exception("Renewal reminders failed; the next run will retry")
        return
    if sent:
        logger.info("Renewal reminders: %d sent", sent)


def scheduled_backup() -> None:
    """The scheduler's backup job, with every error logged and swallowed.

    A backup that stops working is only noticed the day it's needed, so a failure also emails
    the owner. The email's key is the day's backup name, and Resend sends one per key in 24
    hours: hourly retries don't mean hourly emails.
    """
    now = datetime.now(UTC)
    try:
        take_backup(settings, S3BackupStore(settings), now)
    except Exception:
        logger.exception("Backup failed; the next run will retry")
        try:
            send_backup_alert(settings, owner_email(settings), key=backup_key(now))
        except EmailNotSentError as e:
            logger.error("The backup alert wasn't sent either: %s", e)


def create_scheduler() -> BackgroundScheduler:
    """Create a BackgroundScheduler (UTC) with the jobs registered.

    Not started: main.py's lifespan calls start() and shutdown().

    Options on every job:
        max_instances=1: never two copies of the same job at once. If a sync is still
            running when the next one is due, APScheduler skips the new one.
        coalesce=True: if several runs were missed (the process was asleep), run once
            when it wakes up, not once per missed run.
        misfire_grace_time: how late a run may still start (see the constants above).
        replace_existing=True: adding a job with an existing id replaces it.
    """
    scheduler = BackgroundScheduler(timezone=UTC)
    scheduler.add_job(
        scheduled_email_sync,
        trigger=IntervalTrigger(minutes=settings.gmail_sync_interval_minutes, timezone=UTC),
        id=EMAIL_SYNC_JOB_ID,
        name="Email sync",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=EMAIL_SYNC_MISFIRE_GRACE_SECONDS,
    )
    scheduler.add_job(
        scheduled_ghosting,
        trigger=CronTrigger(hour=GHOSTING_HOUR_UTC, minute=0, timezone=UTC),
        id=GHOSTING_JOB_ID,
        name="Ghosting",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=GHOSTING_MISFIRE_GRACE_SECONDS,
    )
    scheduler.add_job(
        scheduled_missing_postings,
        # Clock times, like the backup: a server redeployed often would never get there.
        trigger=CronTrigger(hour="*/6", minute=MISSING_POSTINGS_MINUTE, timezone=UTC),
        id=MISSING_POSTINGS_JOB_ID,
        name="Missing postings",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=MISSING_POSTINGS_MISFIRE_GRACE_SECONDS,
    )
    if settings.billing_enabled:
        scheduler.add_job(
            scheduled_renewal_reminders,
            trigger=IntervalTrigger(hours=1, timezone=UTC),
            id=RENEWAL_REMINDERS_JOB_ID,
            name="Renewal reminders",
            replace_existing=True,
            max_instances=1,
            coalesce=True,
            misfire_grace_time=RENEWAL_REMINDERS_MISFIRE_GRACE_SECONDS,
        )
    if backups_enabled(settings):
        scheduler.add_job(
            scheduled_backup,
            trigger=CronTrigger(minute=BACKUP_MINUTE, timezone=UTC),
            id=BACKUP_JOB_ID,
            name="Backup",
            replace_existing=True,
            max_instances=1,
            coalesce=True,
            misfire_grace_time=BACKUP_MISFIRE_GRACE_SECONDS,
        )
    return scheduler

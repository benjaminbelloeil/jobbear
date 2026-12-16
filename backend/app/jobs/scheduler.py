"""APScheduler setup for the in-process background jobs.

Jobs:
    - email_sync: every settings.gmail_sync_interval_minutes. Match and classify the stored,
      unprocessed emails and apply confident status changes (source=EMAIL); see
      services.email_sync. Emails arrive by forwarding, so nothing is fetched.
    - ghosting: once a day. Calls services.ghosting.mark_ghosted.

Each job opens its own session with SessionLocal() (not get_db: there is no request)
and must close it. Prevent overlapping runs (max_instances=1, coalesce=True).
Enabled only when settings.scheduler_enabled is true (see main.py lifespan).
Note: with several uvicorn workers each process would run its own scheduler.
"""

from datetime import UTC, datetime

from apscheduler.schedulers.background import BackgroundScheduler

from app.config import settings
from app.db import SessionLocal
from app.integrations.classifier import Classifier, make_classifier
from app.schemas.email import EmailSyncResult
from app.services.email_sync import sync_emails
from app.services.ghosting import mark_ghosted


def run_email_sync(
    classify: Classifier | None = None, now: datetime | None = None
) -> EmailSyncResult:
    """One email sync pass. Also called by POST /emails/sync (5.3).

    `classify` and `now` exist for tests (a fake classifier, a fixed clock); the scheduler
    passes neither. The real classifier is built here, per run, so a missing API key fails
    this run loudly (ClassifierConfigError) instead of at app startup.
    """
    if classify is None:
        classify = make_classifier(settings)
    with SessionLocal() as db:
        return sync_emails(
            db,
            classify,
            threshold=settings.classifier_confidence_threshold,
            now=now or datetime.now(UTC),
        )


def run_ghosting() -> int:
    """One ghosting pass. Returns the number of applications ghosted."""
    with SessionLocal() as db:
        return mark_ghosted(
            db, now=datetime.now(UTC), ghosted_after_days=settings.ghosted_after_days
        )


def create_scheduler() -> BackgroundScheduler:
    """Create a BackgroundScheduler with the email_sync and ghosting jobs registered."""
    # TODO(me): add both jobs (interval + cron triggers) with stable ids.
    raise NotImplementedError

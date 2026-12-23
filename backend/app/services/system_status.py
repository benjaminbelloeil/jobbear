"""Is JobBear working? One check per moving part, for the status page (and onboarding).

Every check returns a StatusCheck: a state (ok / warning / error / off), one plain
sentence, and a fix when something needs doing. Checks never raise: a check that breaks
reports itself as an error, so one broken part can't hide the others.

What the checks deliberately don't do:
    - Call the AI. The AI check only looks for a key; `run_ai_test` makes one real call, on
      demand, because a call per page load would spend free-tier quota (and money on a
      paid key) just to draw a green dot.
    - Show secrets. Nothing here returns a key, a token or an email address.
"""

import logging
from collections.abc import Callable
from datetime import datetime, timedelta

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.config import Settings
from app.db import SessionLocal
from app.integrations.classifier import ClassifierConfigError, make_classifier
from app.integrations.gmail_client import has_saved_login
from app.models import Email, EmailClassification, SyncRun
from app.schemas.system import CheckState, StatusCheck, SystemStatus
from app.services.ai_usage import metered
from app.services.billing import auto_renew_available, checkout_available
from app.services.review_queue import list_review_queue

logger = logging.getLogger(__name__)

# No email for this long while applying is worth a look: the connection may be broken.
QUIET_INBOX_AFTER = timedelta(days=7)
# A sync older than this, with the scheduler on, means the scheduler isn't running.
STALE_SYNC_FACTOR = 3

GMAIL_LOGIN_FIX = (
    "Sign in again: cd backend && uv run python -m app.scripts.gmail_login "
    "(Google ends test-mode logins every 7 days)."
)


def _ago(moment: datetime, now: datetime) -> str:
    """'5 minutes ago', '3 hours ago', '2 days ago'."""
    seconds = max(0, int((now - moment).total_seconds()))
    for unit, size in (("day", 86400), ("hour", 3600), ("minute", 60)):
        if seconds >= size:
            count = seconds // size
            return f"{count} {unit}{'s' if count != 1 else ''} ago"
    return "just now"


def check_database(db: Session) -> StatusCheck:
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        logger.exception("Status check: database unreachable")
        return StatusCheck(
            id="database",
            label="Database",
            state="error",
            message="JobBear can't reach its database.",
            fix="Start Postgres (docker compose up -d db) and check DATABASE_URL in .env.",
        )
    return StatusCheck(id="database", label="Database", state="ok", message="Connected.")


def check_ai(settings: Settings) -> StatusCheck:
    provider = settings.ai_provider
    name = {"anthropic": "Claude", "gemini": "Gemini"}[provider]
    key = settings.anthropic_api_key if provider == "anthropic" else settings.gemini_api_key
    if not key.strip():
        return StatusCheck(
            id="ai",
            label="AI model",
            state="error",
            message=f"{name} is selected but has no API key, so emails can't be sorted.",
            fix=f"Add {provider.upper()}_API_KEY to .env and restart the API.",
        )
    return StatusCheck(
        id="ai",
        label="AI model",
        state="ok",
        message=f"{name} key is set. Use “Test AI” to make one real call.",
    )


def check_email_connection(settings: Settings) -> StatusCheck:
    """How email gets in: Gmail (read-only) if on, else the forwarding endpoint."""
    if settings.gmail_enabled:
        # Read the saved login only: refreshing it here would call Google on every page view.
        if not has_saved_login(settings.google_token_path):
            return StatusCheck(
                id="email",
                label="Email connection",
                state="error",
                message="Gmail is turned on, but its login is missing or expired.",
                fix=GMAIL_LOGIN_FIX,
            )
        return StatusCheck(
            id="email",
            label="Email connection",
            state="ok",
            message="Gmail connected, read-only.",
        )
    if settings.inbound_email_secret:
        if settings.inbound_email_domain:
            message = (
                "Forwarding is ready: each account has its own address at "
                f"{settings.inbound_email_domain}."
            )
        else:
            message = "Forwarding is ready: emails POSTed to /emails/inbound are accepted."
        return StatusCheck(id="email", label="Email connection", state="ok", message=message)
    return StatusCheck(
        id="email",
        label="Email connection",
        state="error",
        message="No way for email to arrive: Gmail is off and forwarding has no secret.",
        fix="Connect Gmail (docs/self-hosting.md, section 3) or set INBOUND_EMAIL_SECRET.",
    )


def check_last_email(db: Session, user_id: int, now: datetime) -> StatusCheck:
    newest = db.scalar(select(func.max(Email.received_at)).where(Email.user_id == user_id))
    if newest is None:
        return StatusCheck(
            id="last_email",
            label="Last email",
            state="warning",
            message="No emails yet.",
            fix="Once email is connected, run a sync from the Inbox.",
        )
    if now - newest > QUIET_INBOX_AFTER:
        return StatusCheck(
            id="last_email",
            label="Last email",
            state="warning",
            message=f"Newest email arrived {_ago(newest, now)}.",
            fix="If you're still applying, check the email connection above.",
        )
    return StatusCheck(
        id="last_email",
        label="Last email",
        state="ok",
        message=f"Newest email arrived {_ago(newest, now)}.",
    )


def check_last_sync(db: Session, settings: Settings, now: datetime) -> StatusCheck:
    run = db.scalars(select(SyncRun).order_by(SyncRun.finished_at.desc()).limit(1)).first()
    if run is None:
        return StatusCheck(
            id="last_sync",
            label="Last sync",
            state="warning",
            message="Never synced.",
            fix="Press “Sync now” in the Inbox.",
        )
    when = _ago(run.finished_at, now)
    counts = f"{run.processed} processed, {run.auto_updated} updated, {run.needs_review} for review"
    if run.fetch_error:
        return StatusCheck(
            id="last_sync",
            label="Last sync",
            state="error",
            message=f"{when}: {counts}. Fetching new email failed: {run.fetch_error}",
            fix=GMAIL_LOGIN_FIX if "not connected" in run.fetch_error else None,
        )
    if run.stopped_early or run.errors:
        return StatusCheck(
            id="last_sync",
            label="Last sync",
            state="warning",
            message=f"{when}: {counts}, {run.errors} failed and will retry.",
            fix="Usually the AI provider was busy or out of quota; the next sync retries.",
        )
    stale_after = timedelta(minutes=settings.gmail_sync_interval_minutes * STALE_SYNC_FACTOR)
    if settings.scheduler_enabled and now - run.finished_at > stale_after:
        return StatusCheck(
            id="last_sync",
            label="Last sync",
            state="warning",
            message=f"{when}, but the schedule should have run since.",
            fix="Restart the API; the background scheduler may have stopped.",
        )
    return StatusCheck(id="last_sync", label="Last sync", state="ok", message=f"{when}: {counts}.")


def check_review_queue(db: Session, settings: Settings, user_id: int) -> StatusCheck:
    waiting = len(list_review_queue(db, user_id))
    if waiting == 0:
        return StatusCheck(
            id="review", label="Review queue", state="ok", message="Nothing waiting for you."
        )
    return StatusCheck(
        id="review",
        label="Review queue",
        state="warning",
        message=f"{waiting} {'email waits' if waiting == 1 else 'emails wait'} for a decision.",
        fix="Open the Inbox to link or dismiss them.",
    )


def check_scheduler(settings: Settings) -> StatusCheck:
    if not settings.scheduler_enabled:
        return StatusCheck(
            id="scheduler",
            label="Automatic sync",
            state="off",
            message="Off: email is only synced when you press “Sync now”.",
            fix="Set SCHEDULER_ENABLED=true in .env to sync on a schedule.",
        )
    return StatusCheck(
        id="scheduler",
        label="Automatic sync",
        state="ok",
        message=f"On, every {settings.gmail_sync_interval_minutes} minutes.",
    )


def check_payments(settings: Settings) -> StatusCheck:
    """Whether passes can be sold. Reads the settings only; it doesn't call Polar."""

    def result(state: CheckState, message: str, fix: str | None = None) -> StatusCheck:
        return StatusCheck(id="payments", label="Payments", state=state, message=message, fix=fix)

    if not settings.billing_enabled:
        return result("off", "Off: every account has full access and there's nothing to buy.")
    if not checkout_available(settings) or not settings.polar_webhook_secret:
        return result(
            "error",
            "Passes are turned on, but Polar isn't fully set up, so nobody can pay.",
            "Fill in the POLAR_* settings (docs/deploying.md, section 10).",
        )
    if settings.polar_server == "sandbox":
        return result(
            "warning",
            "Polar is in test mode: checkout works, but no real money moves.",
            "Set POLAR_SERVER=production with the production keys to start selling.",
        )
    if not auto_renew_available(settings):
        return result("ok", "Passes are on sale. Automatic renewal isn't set up.")
    return result("ok", "Passes and automatic renewal are on sale through Polar.")


def _safe(check: Callable[[], StatusCheck], check_id: str, label: str) -> StatusCheck:
    """Run one check; if it raises, report that as its result instead of failing the page."""
    try:
        return check()
    except Exception:
        logger.exception("Status check %s crashed", check_id)
        return StatusCheck(
            id=check_id,
            label=label,
            state="error",
            message="This check failed unexpectedly; see the server log.",
        )


def get_system_status(db: Session, settings: Settings, now: datetime, user_id: int) -> SystemStatus:
    checks = [
        _safe(lambda: check_database(db), "database", "Database"),
        _safe(lambda: check_ai(settings), "ai", "AI model"),
        _safe(lambda: check_email_connection(settings), "email", "Email connection"),
        _safe(lambda: check_last_email(db, user_id, now), "last_email", "Last email"),
        _safe(lambda: check_last_sync(db, settings, now), "last_sync", "Last sync"),
        _safe(lambda: check_review_queue(db, settings, user_id), "review", "Review queue"),
        _safe(lambda: check_scheduler(settings), "scheduler", "Automatic sync"),
        _safe(lambda: check_payments(settings), "payments", "Payments"),
    ]
    return SystemStatus(checked_at=now, checks=checks)


# A made-up email with an obvious answer: if the model gets this wrong, something is off.
TEST_SUBJECT = "Interview invitation: Software Engineer at Example Corp"
TEST_BODY = "Hi, we enjoyed your application and would like to invite you to an interview."


def run_ai_test(settings: Settings) -> StatusCheck:
    """Make one real classifier call on a made-up email and report how it went."""
    try:
        result = metered(make_classifier(settings), SessionLocal)(TEST_SUBJECT, TEST_BODY)
    except ClassifierConfigError as e:
        return StatusCheck(id="ai", label="AI model", state="error", message=str(e))
    except Exception as e:
        # The provider's message names the problem (bad key, quota) without email content.
        logger.exception("AI test call failed")
        return StatusCheck(
            id="ai",
            label="AI model",
            state="error",
            message=f"The test call failed ({type(e).__name__}).",
            fix="Check the API key in .env, or wait a minute if the free tier is busy.",
        )
    if result.classification != EmailClassification.INTERVIEW_INVITE:
        label = result.classification.value
        return StatusCheck(
            id="ai",
            label="AI model",
            state="warning",
            message=f"Answered, but labelled an obvious interview invite as {label}.",
            fix="Try another model in .env; this one may sort your emails poorly.",
        )
    return StatusCheck(
        id="ai",
        label="AI model",
        state="ok",
        message=f"Test call worked: sorted the test email right ({result.confidence:.0%} sure).",
    )

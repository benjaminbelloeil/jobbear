"""The user's in-app choices (weekly goal, onboarding done) and the onboarding checklist.

Onboarding is "finished" on the server, not in the browser (localStorage): the redirect to
/welcome must not come back on a new laptop or after clearing the browser, and 6.8d's
multi-user version needs it per account anyway.

The checklist is computed from real state every time, never ticked by a click: "email
connected" means an email actually arrived, "applications" means rows exist. So it can't
drift from the truth, and it re-checks itself when something breaks later.
"""

from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.config import Settings
from app.models import Application, Email
from app.models.preferences import Preferences
from app.schemas.preferences import (
    EmailAction,
    OnboardingItem,
    OnboardingStatus,
    PreferencesRead,
    PreferencesUpdate,
)
from app.schemas.system import StatusCheck
from app.services.system_status import check_ai, check_email_connection
from app.services.user_settings import (
    FOLLOW_UP_AFTER_DAYS,
    effective_ghosted_after_days,
    effective_threshold,
)


def get_preferences(db: Session, user_id: int) -> Preferences:
    """The user's preferences row, created empty on first use. Not committed here.

    ON CONFLICT DO NOTHING: two first requests at once (the redirect check and the page)
    would otherwise both INSERT the same user_id and one would fail on the primary key.
    """
    prefs = db.get(Preferences, user_id)
    if prefs is None:
        db.execute(pg_insert(Preferences).values(user_id=user_id).on_conflict_do_nothing())
        prefs = db.get(Preferences, user_id, populate_existing=True)
        assert prefs is not None  # inserted just now, or by the other request
    return prefs


def effective_weekly_goal(db: Session, settings: Settings, user_id: int) -> int:
    """The user's goal if they chose one, else the .env default."""
    chosen = db.scalar(select(Preferences.weekly_goal).where(Preferences.user_id == user_id))
    return chosen if chosen is not None else settings.weekly_goal


def read_preferences(db: Session, settings: Settings, user_id: int) -> PreferencesRead:
    prefs = get_preferences(db, user_id)
    return PreferencesRead(
        weekly_goal=prefs.weekly_goal if prefs.weekly_goal is not None else settings.weekly_goal,
        weekly_goal_chosen=prefs.weekly_goal is not None,
        ghosted_after_days=effective_ghosted_after_days(db, settings, user_id),
        auto_update_above=round(effective_threshold(db, settings, user_id) * 100),
        follow_up_after_days=prefs.follow_up_after_days or FOLLOW_UP_AFTER_DAYS,
        blocked_senders=prefs.blocked_senders,
        onboarding_completed_at=prefs.onboarding_completed_at,
        time_zone=prefs.time_zone,
    )


def update_preferences(
    db: Session, settings: Settings, user_id: int, update: PreferencesUpdate, now: datetime
) -> PreferencesRead:
    prefs = get_preferences(db, user_id)
    if update.weekly_goal is not None:
        prefs.weekly_goal = update.weekly_goal
    if update.ghosted_after_days is not None:
        prefs.ghosted_after_days = update.ghosted_after_days
    if update.auto_update_above is not None:
        prefs.auto_update_above = update.auto_update_above
    if update.follow_up_after_days is not None:
        prefs.follow_up_after_days = update.follow_up_after_days
    if update.blocked_senders is not None:
        prefs.blocked_senders = update.blocked_senders
    if update.time_zone is not None:
        prefs.time_zone = update.time_zone
    if update.onboarding_completed is True and prefs.onboarding_completed_at is None:
        prefs.onboarding_completed_at = now  # keep the first time; finishing twice is a no-op
    elif update.onboarding_completed is False:
        prefs.onboarding_completed_at = None
    db.commit()
    return read_preferences(db, settings, user_id)


def _email_step(
    settings: Settings, connection: StatusCheck, emails: int
) -> tuple[str, EmailAction]:
    """The email step's sentence, and which way in the page should offer.

    "Connected" is only said when this account really has a way in. A forwarding secret
    alone isn't one for a user: without INBOUND_EMAIL_DOMAIN there's no personal address to
    forward to, so the server accepts forwarded email but nobody can send it any.
    """
    if connection.state != "ok":
        return connection.fix or connection.message, "connect"
    received = f"{emails} {'email' if emails == 1 else 'emails'} received."
    if settings.gmail_enabled:
        if emails:
            return received, "sync"
        return "Gmail is connected. Press “Sync now” to fetch your first emails.", "sync"
    if settings.inbound_email_domain:
        if emails:
            return received, "forwarding"
        return (
            "Forward your job emails to your private JobBear address. "
            "It takes two minutes in Gmail or Outlook.",
            "forwarding",
        )
    if emails:
        return received, "connect"
    return (
        "No email can reach your account yet: Gmail is off and this server has no "
        "personal forwarding addresses. Connect Gmail to start.",
        "connect",
    )


def onboarding_status(db: Session, settings: Settings, user_id: int) -> OnboardingStatus:
    prefs = get_preferences(db, user_id)
    emails = db.scalar(select(func.count()).where(Email.user_id == user_id)) or 0
    applications = db.scalar(select(func.count()).where(Application.user_id == user_id)) or 0

    connection = check_email_connection(settings)
    email_detail, email_action = _email_step(settings, connection, emails)

    ai = check_ai(settings)
    goal = prefs.weekly_goal
    return OnboardingStatus(
        completed_at=prefs.onboarding_completed_at,
        items=[
            OnboardingItem(
                id="email",
                label="Connect your email",
                done=connection.state == "ok" and emails > 0,
                detail=email_detail,
                action=email_action,
            ),
            OnboardingItem(
                id="ai",
                label="AI can sort your emails",
                done=ai.state == "ok",
                detail=ai.fix or ai.message,
            ),
            OnboardingItem(
                id="applications",
                label="Add your applications",
                done=applications > 0,
                detail=(
                    f"{applications} {'application' if applications == 1 else 'applications'} "
                    "tracked."
                    if applications
                    else "None yet."
                ),
            ),
            OnboardingItem(
                id="goal",
                label="Set a weekly goal",
                done=goal is not None,
                detail=f"{goal} applications a week." if goal is not None else "Not set yet.",
            ),
        ],
    )

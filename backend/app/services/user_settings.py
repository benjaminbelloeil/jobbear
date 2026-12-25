"""Settings each user can change, with the server's .env value as the default.

`preferences` holds what a user chose; NULL means "not chosen", and then the server default
applies. Everything that acts on these numbers (ghosting, the email sync, the inbox) asks
here, so the choice a user sees in Settings is the one the jobs really use.
"""

from datetime import UTC, tzinfo
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.integrations.email_parsing import email_address
from app.models.preferences import Preferences

# A follow-up is worth sending after a week without a reply.
FOLLOW_UP_AFTER_DAYS = 7


def effective_ghosted_after_days(db: Session, settings: Settings, user_id: int) -> int:
    chosen = db.scalar(select(Preferences.ghosted_after_days).where(Preferences.user_id == user_id))
    return chosen if chosen is not None else settings.ghosted_after_days


def effective_threshold(db: Session, settings: Settings, user_id: int) -> float:
    """How sure the AI must be (0..1) before it changes a status by itself."""
    chosen = db.scalar(select(Preferences.auto_update_above).where(Preferences.user_id == user_id))
    return chosen / 100 if chosen is not None else settings.classifier_confidence_threshold


def user_zone(db: Session, user_id: int) -> tzinfo:
    """The user's time zone, or UTC while no browser has told us."""
    name = db.scalar(select(Preferences.time_zone).where(Preferences.user_id == user_id))
    return ZoneInfo(name) if name else UTC


def chosen_ghosting_days(db: Session) -> dict[int, int]:
    """user_id -> days, only for users who chose their own (the daily job covers everyone)."""
    rows = db.execute(
        select(Preferences.user_id, Preferences.ghosted_after_days).where(
            Preferences.ghosted_after_days.is_not(None)
        )
    )
    return {user_id: days for user_id, days in rows if days is not None}


def chosen_thresholds(db: Session) -> dict[int, float]:
    """user_id -> threshold (0..1), only for users who chose their own."""
    rows = db.execute(
        select(Preferences.user_id, Preferences.auto_update_above).where(
            Preferences.auto_update_above.is_not(None)
        )
    )
    return {user_id: percent / 100 for user_id, percent in rows if percent is not None}


def is_blocked_sender(db: Session, user_id: int, sender: str) -> bool:
    """Did this user choose never to read email from this sender?

    An entry with an "@" is one address. A domain covers its subdomains too, compared at the
    dot, so "indeed.com" blocks "mail.indeed.com" but not "notindeed.com".
    """
    blocked = db.scalar(select(Preferences.blocked_senders).where(Preferences.user_id == user_id))
    if not blocked:
        return False
    address = email_address(sender)
    domain = address.rpartition("@")[2]
    return any(
        address == entry if "@" in entry else domain == entry or domain.endswith(f".{entry}")
        for entry in blocked
    )

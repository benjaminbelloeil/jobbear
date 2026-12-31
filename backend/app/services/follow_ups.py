"""When an application is due a follow-up from the user.

One rule for the calendar and for "Needs you" (GET /applications?needs_you=true), so that both
always name the same day. Worked out on every read, never stored.
"""

from datetime import date, datetime

from sqlalchemy import ColumnElement, Date, and_, cast, func, or_, select
from sqlalchemy.orm import Session

from app.models import Application, ApplicationStatus, Company, NextAction
from app.models.preferences import Preferences
from app.services.status_rules import NEEDS_YOU
from app.services.user_settings import FOLLOW_UP_AFTER_DAYS, user_zone

# A nudge at most: nothing here is waiting for the user to do something of their own.
WAITING_STEPS = (NextAction.WAITING, NextAction.FOLLOW_UP)

# Not when the user said that the company has no address (services.contact.set_no_contact).
SOMEBODY_TO_WRITE_TO = ~(
    select(Company.id)
    .where(Company.id == Application.company_id, Company.no_contact_email)
    .correlate(Application)
    .exists()
)

# Only while there is no answer, and unless the user picked another next step.
WAITING_FOR_REPLY = and_(
    Application.status == ApplicationStatus.APPLIED,
    Application.next_action.in_(WAITING_STEPS),
    SOMEBODY_TO_WRITE_TO,
)


def follow_up_day(db: Session, user_id: int) -> ColumnElement[date]:
    """SQL for the day an application reaches the user's own "follow up after" setting.

    Counted from the last thing that happened, the user's own follow-up included, on the day it
    was for the user: an evening in America is already tomorrow in UTC. Postgres `greatest()`
    skips NULLs, so with neither moment it counts from the day they applied.
    """
    chosen = db.scalar(
        select(Preferences.follow_up_after_days).where(Preferences.user_id == user_id)
    )
    last_moment = func.greatest(Application.last_activity_at, Application.followed_up_at)
    last_day = cast(func.timezone(str(user_zone(db, user_id)), last_moment), Date)
    # A Postgres date plus a whole number is the date that many days later.
    return func.coalesce(last_day, Application.applied_at) + (chosen or FOLLOW_UP_AFTER_DAYS)


def follow_up_due(db: Session, user_id: int, now: datetime) -> ColumnElement[bool]:
    """SQL for "a follow-up whose day has come"."""
    today = now.astimezone(user_zone(db, user_id)).date()
    return and_(
        or_(WAITING_FOR_REPLY, Application.next_action == NextAction.FOLLOW_UP),
        SOMEBODY_TO_WRITE_TO,
        follow_up_day(db, user_id) <= today,
    )


def needs_the_user(db: Session, user_id: int, now: datetime) -> ColumnElement[bool]:
    """SQL for "the next step is yours": a step to take, or a follow-up whose day has come."""
    return or_(
        Application.next_action.in_(NEEDS_YOU - {NextAction.FOLLOW_UP}),
        follow_up_due(db, user_id, now),
    )

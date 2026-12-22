"""Daily job logic: mark stale applications as GHOSTED.

Rule:
    An application in APPLIED whose last activity (last_activity_at, falling back to
    applied_at) is N or more days ago moves to GHOSTED, with next_action NONE, and gets a
    status_events row with source=SYSTEM and a note like "No response after 21 days".
    N is the user's own choice in Settings, else `settings.ghosted_after_days` (default 21).

Must go through `status_rules.change_status` so the event is always written.
Must be idempotent: running it twice in a day changes nothing the second time.
"""

from datetime import datetime, timedelta

from sqlalchemy import ColumnElement, and_, or_, select
from sqlalchemy.orm import Session

from app.models import Application, ApplicationStatus, EventSource
from app.services.status_rules import change_status
from app.services.user_settings import chosen_ghosting_days


def mark_ghosted(db: Session, now: datetime, ghosted_after_days: int) -> int:
    """Ghost every stale APPLIED application and return how many were updated.

    `now` is a parameter (not datetime.now() inside) so tests can control time. Pass a
    timezone-aware datetime: last_activity_at is stored as `timestamptz`.
    `ghosted_after_days` is the default for users who didn't choose their own.

    Idempotent: a ghosted application is no longer APPLIED, so a second run does not
    select it again and writes no second event.

    One pass for the default, then one per distinct number users chose. Each has a fixed
    cutoff date, which keeps the index usable; a per-row cutoff joined from preferences
    would make Postgres compute it for every APPLIED row.
    """
    chosen = chosen_ghosting_days(db)
    count = _ghost(db, now, ghosted_after_days, Application.user_id.not_in(list(chosen)))
    for days in sorted(set(chosen.values())):
        users = [user_id for user_id, wanted in chosen.items() if wanted == days]
        count += _ghost(db, now, days, Application.user_id.in_(users))
    db.commit()
    return count


def _ghost(db: Session, now: datetime, ghosted_after_days: int, who: ColumnElement[bool]) -> int:
    """Ghost the stale applications of `who`. Not committed: mark_ghosted does it once."""
    cutoff = now - timedelta(days=ghosted_after_days)

    # Two branches instead of COALESCE(last_activity_at, applied_at): a function around the
    # column would stop Postgres from range-scanning ix_applications_status_last_activity.
    # applied_at is a DATE, so compare it to the cutoff's calendar day.
    stale = (
        select(Application)
        .where(
            who,
            Application.status == ApplicationStatus.APPLIED,
            or_(
                Application.last_activity_at <= cutoff,
                and_(
                    Application.last_activity_at.is_(None),
                    Application.applied_at <= cutoff.date(),
                ),
            ),
        )
        .order_by(Application.id)
        # Two overlapping runs (e.g. two workers) skip rows the other one already locked,
        # instead of both ghosting the same application and writing duplicate events.
        .with_for_update(skip_locked=True)
    )
    applications = db.scalars(stale).all()

    note = f"No response after {ghosted_after_days} days"
    for application in applications:
        change_status(db, application, ApplicationStatus.GHOSTED, EventSource.SYSTEM, note=note)
    return len(applications)

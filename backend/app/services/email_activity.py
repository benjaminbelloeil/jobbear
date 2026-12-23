"""What JobBear did with a user's email: the numbers behind the Settings graphs.

Every email ends up in exactly one place, so the parts always add up to the total:

    updated  the AI changed an application's status, or added the application, by itself
    asked    it needed the user: waiting in the Inbox now, or already decided by them
    filed    read, and there was nothing to change (a receipt, or not about a job)
    unread   stored but not read yet: the next sync picks it up

"Waiting" is asked of the review queue itself instead of being worked out again here, so
this page and the Inbox badge can't disagree.

Days are UTC days. The browser labels them as such; an email that arrives near midnight can
land on the neighbouring day, which doesn't matter for a 30-day picture.
"""

from collections import Counter
from collections.abc import Sequence
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Application, Email, StatusEvent
from app.schemas.email import EmailActivity, EmailDay, EmailOutcome, EmailRecord, StoredCounts
from app.services.review_queue import STATUS_LABELS, list_review_queue

RECENT_SHOWN = 8


def _outcome(email: Email, waiting: set[int], changed: set[int | None]) -> EmailOutcome:
    # reviewed_at first: a status the user confirmed also has an event linked to the email,
    # and that was their decision, not the AI's.
    if email.reviewed_at is not None:
        return "asked"
    # Before `waiting`: the Inbox also lists emails the sync hasn't read yet.
    if email.processed_at is None:
        return "unread"
    if email.id in waiting:
        return "asked"
    return "updated" if email.id in changed else "filed"


def _count(db: Session, model: type[Application] | type[Email], user_id: int) -> int:
    return db.scalar(select(func.count()).select_from(model).where(model.user_id == user_id)) or 0


def _stored(db: Session, user_id: int) -> StoredCounts:
    events = (
        select(func.count())
        .select_from(StatusEvent)
        .join(Application, Application.id == StatusEvent.application_id)
        .where(Application.user_id == user_id)
    )
    return StoredCounts(
        emails=_count(db, Email, user_id),
        applications=_count(db, Application, user_id),
        status_changes=db.scalar(events) or 0,
    )


def _sureness(emails: Sequence[Email]) -> list[int]:
    """How sure the AI was, in whole percent, for each email that could change a status.

    Settings uses this to show what another threshold would have done. Rounded down, so
    "at least 80" gives the same answer here as `confidence >= 0.80` does in the sync
    (the tiny addition undoes float noise: 0.29 * 100 is 28.999999999999996).
    """
    return sorted(
        int(email.confidence * 100 + 1e-6)
        for email in emails
        if email.confidence is not None
        and email.application_id is not None
        and email.classification in STATUS_LABELS
    )


def email_activity(db: Session, user_id: int, days: int, now: datetime) -> EmailActivity:
    """The last `days` days including today, oldest first, with empty days as zeros."""
    first_day = now.date() - timedelta(days=days - 1)
    since = now.replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=days - 1)
    emails = db.scalars(
        select(Email)
        .where(Email.user_id == user_id, Email.received_at >= since, Email.received_at <= now)
        .order_by(Email.received_at.desc(), Email.id.desc())
    ).all()
    waiting = {email.id for email in list_review_queue(db, user_id)}
    changed = set(
        db.scalars(
            select(StatusEvent.email_id)
            .join(Email, Email.id == StatusEvent.email_id)
            .where(Email.user_id == user_id)
        )
    )
    outcomes = {email.id: _outcome(email, waiting, changed) for email in emails}
    per_day = Counter((e.received_at.astimezone(now.tzinfo).date(), outcomes[e.id]) for e in emails)
    totals = Counter(outcomes.values())

    return EmailActivity(
        days=[
            EmailDay(
                day=day,
                updated=per_day[day, "updated"],
                asked=per_day[day, "asked"],
                filed=per_day[day, "filed"],
                unread=per_day[day, "unread"],
            )
            for day in (first_day + timedelta(days=i) for i in range(days))
        ],
        received=len(emails),
        updated=totals["updated"],
        asked=totals["asked"],
        filed=totals["filed"],
        unread=totals["unread"],
        waiting=len(waiting),
        sureness=_sureness(emails),
        recent=[
            EmailRecord(
                id=email.id,
                sender=email.sender,
                received_at=email.received_at,
                classification=email.classification,
                confidence=email.confidence,
                outcome=outcomes[email.id],
            )
            for email in emails[:RECENT_SHOWN]
        ],
        stored=_stored(db, user_id),
    )

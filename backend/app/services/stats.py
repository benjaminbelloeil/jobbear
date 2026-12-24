"""Analytics for the dashboard.

Definitions (write them down precisely before coding; they are interview questions):
    - response_rate: share of applications that got *any* reply
      (moved past APPLIED to anything except GHOSTED / WITHDRAWN).
    - oa_rate: share of applications that ever reached OA.
    - interview_rate: share that ever reached INTERVIEWING.
      "Ever reached" means you must look at status_events, not only the current status.
    - avg_days_to_first_response: mean days between applied_at and the first
      non-SYSTEM status event after APPLIED. None when there is no data.
    - weekly: applications per ISO week (Monday start) vs. settings.weekly_goal,
      including weeks with zero applications.

Edge cases (decided in 3.1):
    - Zero applications: every rate is 0.0 (never divide by zero) and the average is
      None, not 0. An average of 0 days would claim everyone replied instantly.
    - Applications but no replies yet: the average is None as well ("no data yet").
    - APPLIED -> OA -> REJECTED counts toward oa_rate and response_rate: the company
      did answer, even though the current status is REJECTED.
    - GHOSTED is not a response: it is a SYSTEM event (our daily job), not a reply
      from the company. SYSTEM events never count as a reply.
    - APPLIED -> GHOSTED -> INTERVIEWING is a response (a late reply). Its first
      response is the INTERVIEWING event, because the GHOSTED one is SYSTEM.
    - WITHDRAWN is not a response either: it is my own move, not the company's.
    - The creation event (from_status is NULL, to_status APPLIED) is not a reply.
    - A change the user undid never happened, and the undo is not a reply either: only
      changes that stand count (StatusEvent.stands).
    - by_status always has all 8 ApplicationStatus keys; missing ones are 0.

Every function takes the user's id and counts only that user's applications (6.8d).
"""

from datetime import date, timedelta

from sqlalchemy import ColumnElement, Date, Select, and_, cast, distinct, func, select
from sqlalchemy.orm import Session

from app.models.application import Application
from app.models.enums import ApplicationSource, ApplicationStatus, EventSource
from app.models.status_event import StatusEvent
from app.schemas.stats import SourceStat, StatsSummary, WeeklyStat, WeeklyStats

# Statuses that never count as a reply from the company: APPLIED is the starting
# point, GHOSTED is our own SYSTEM job, WITHDRAWN is the user's own move.
# SYSTEM events come from two places. The ghosting job moves to GHOSTED, which is in
# this tuple, so it never counts. The Notion import replays real history (a rejection
# that really happened), so it DOES count for the rates, but its timestamps are the
# import time, not when the company replied: see _avg_days_to_first_response.
NOT_A_REPLY = (ApplicationStatus.APPLIED, ApplicationStatus.GHOSTED, ApplicationStatus.WITHDRAWN)


# get_summary is built from the five small helpers below; each one is a single
# query (or plain arithmetic) that can be tested on its own.


def _events_of(user_id: int) -> Select[int]:
    """Count distinct applications among one user's standing status events (the caller filters).

    Status events have no user_id of their own: they belong to a user through their
    application, so the join is what keeps one user's numbers out of another's.
    """
    return (
        select(func.count(distinct(StatusEvent.application_id)))
        .join(Application, StatusEvent.application_id == Application.id)
        .where(Application.user_id == user_id, StatusEvent.stands())
    )


def _count_by_status(db: Session, user_id: int) -> dict[ApplicationStatus, int]:
    """How many applications are in each status right now.

    Always returns all 8 statuses; a status nobody is in maps to 0.
    """
    result = {x: 0 for x in ApplicationStatus}
    stmt = (
        select(Application.status, func.count())
        .where(Application.user_id == user_id)
        .group_by(Application.status)
    )
    counts = dict(db.execute(stmt).all())
    result.update(counts)
    return result


def _rate(part: int, total: int) -> float:
    """part / total, or 0.0 when total is 0."""
    if total == 0:
        return 0.0
    return part / total


def _count_ever_reached(db: Session, user_id: int, status: ApplicationStatus) -> int:
    """How many different applications have *ever* had an event moving them to `status`.

    Reads status_events, not Application.status.
    """
    stmt = _events_of(user_id).where(StatusEvent.to_status == status)
    return db.scalar(stmt) or 0


def _count_responded(db: Session, user_id: int) -> int:
    """How many different applications got any reply.

    A reply is an event whose to_status is not APPLIED, GHOSTED or WITHDRAWN.
    """
    stmt = _events_of(user_id).where(StatusEvent.to_status.not_in(NOT_A_REPLY))
    return db.scalar(stmt) or 0


def _avg_days_to_first_response(db: Session, user_id: int) -> float | None:
    """Average days from applied_at to each application's first reply. None if no replies.

    Only MANUAL and EMAIL events count here, because only they carry the real time of the
    reply. SYSTEM events are either ghosting (not a reply) or the Notion import, whose
    occurred_at is the moment of the import: counting those would measure "applied ->
    imported", not "applied -> answered". Imported apps still count toward the rates.
    """
    stmt = (
        select(
            StatusEvent.application_id, func.min(StatusEvent.occurred_at).label("first_reply_at")
        )
        .where(StatusEvent.to_status.not_in(NOT_A_REPLY))
        .where(StatusEvent.source != EventSource.SYSTEM, StatusEvent.stands())
        .group_by(StatusEvent.application_id)
    )
    first_reply = stmt.subquery()
    days = cast(first_reply.c.first_reply_at, Date) - Application.applied_at
    outer = (
        select(func.avg(days))
        .select_from(Application)
        .join(first_reply, first_reply.c.application_id == Application.id)
        .where(Application.user_id == user_id)
    )
    avg = db.scalar(outer)
    if avg is None:
        return None
    return float(avg)


def get_summary(db: Session, user_id: int) -> StatsSummary:
    """Compute the StatsSummary described in the module docstring."""
    by_status = _count_by_status(db, user_id)
    total = sum(by_status.values())
    return StatsSummary(
        total=total,
        by_status=by_status,
        response_rate=_rate(_count_responded(db, user_id), total),
        oa_rate=_rate(_count_ever_reached(db, user_id, ApplicationStatus.OA), total),
        interview_rate=_rate(
            _count_ever_reached(db, user_id, ApplicationStatus.INTERVIEWING), total
        ),
        avg_days_to_first_response=_avg_days_to_first_response(db, user_id),
    )


def get_weekly(db: Session, user_id: int, weeks: int, goal: int) -> WeeklyStats:
    """Return the last `weeks` ISO weeks (oldest first), zero-filled, with the goal.

    Gap filling happens in Python, not with Postgres generate_series:
    - The query stays a plain GROUP BY, the same shape as _count_by_status.
    - The list of Mondays is built from date.today() and timedelta, so it can be
      read and checked without a database.
    - At most 52 weeks come back, so filling the gaps in Python costs nothing.
    Trade-off: generate_series + LEFT JOIN would do it all in one query and use
    the database's clock for "this week". Here "this week" follows the server's
    date.today() instead.
    """
    week_label = func.date_trunc("week", Application.applied_at)
    today = date.today()
    this_monday = today - timedelta(days=today.weekday())
    oldest_monday = this_monday - timedelta(weeks=weeks - 1)
    stmt = (
        select(week_label, func.count())
        .where(Application.user_id == user_id, Application.applied_at >= oldest_monday)
        .group_by(week_label)
    )
    rows = db.execute(stmt).all()
    counts: dict[date, int] = {}
    for monday, count in rows:
        counts[monday.date()] = count
    mondays: list[date] = []
    for i in range(weeks):
        mondays.append(oldest_monday + timedelta(weeks=i))
    rows_out: list[WeeklyStat] = []
    for monday in mondays:
        n = counts.get(monday, 0)
        rows_out.append(WeeklyStat(week_start=monday, applications=n, goal=goal))
    return WeeklyStats(weeks=rows_out, goal=goal)


def _count_replied_by_source(
    db: Session, user_id: int, condition: ColumnElement[bool]
) -> dict[ApplicationSource, int]:
    """Per source, how many different applications have an event matching `condition`.

    Groups by Application.source (ATS, REFERRAL, ...), not StatusEvent.source
    (MANUAL / EMAIL / SYSTEM), which is a different column with the same name.
    distinct matters: one application can have several reply events.
    """
    stmt = (
        select(Application.source, func.count(distinct(StatusEvent.application_id)))
        .join(Application, StatusEvent.application_id == Application.id)
        .where(Application.user_id == user_id, condition, StatusEvent.stands())
        .group_by(Application.source)
    )
    return {source: count for source, count in db.execute(stmt).all()}


def get_by_source(db: Session, user_id: int) -> list[SourceStat]:
    """Response and interview rate per application source, one row per source.

    Three grouped queries (applications, replied, interviewed), merged in Python, so the
    query count stays at 3 however many sources exist.

    All 5 sources are always listed, even with 0 applications (rates 0.0). The chart then
    always has the same rows, matching by_status, which always has all 8 statuses.
    """
    apps_stmt = (
        select(Application.source, func.count())
        .where(Application.user_id == user_id)
        .group_by(Application.source)
    )
    apps: dict[ApplicationSource, int] = {s: n for s, n in db.execute(apps_stmt).all()}
    responded = _count_replied_by_source(db, user_id, StatusEvent.to_status.not_in(NOT_A_REPLY))
    interviewed = _count_replied_by_source(
        db, user_id, StatusEvent.to_status == ApplicationStatus.INTERVIEWING
    )
    rows: list[SourceStat] = []
    for source in ApplicationSource:
        n = apps.get(source, 0)
        rows.append(
            SourceStat(
                source=source,
                applications=n,
                response_rate=_rate(responded.get(source, 0), n),
                interview_rate=_rate(interviewed.get(source, 0), n),
            )
        )
    return rows


def count_by_resume(db: Session, user_id: int) -> dict[int, tuple[int, int, int]]:
    """Per resume version: (applications sent, that got a reply, that reached an interview).

    One query. The left join keeps applications without events, and distinct is needed
    because an application has one row here per event. Versions never sent are left out.
    """
    application = distinct(Application.id)
    stmt = (
        select(
            Application.resume_id,
            func.count(application),
            func.count(application).filter(StatusEvent.to_status.not_in(NOT_A_REPLY)),
            func.count(application).filter(StatusEvent.to_status == ApplicationStatus.INTERVIEWING),
        )
        # In the join, not the WHERE: an application whose only event was undone still counts
        # as sent.
        .outerjoin(
            StatusEvent, and_(StatusEvent.application_id == Application.id, StatusEvent.stands())
        )
        .where(Application.user_id == user_id, Application.resume_id.is_not(None))
        .group_by(Application.resume_id)
    )
    return {
        resume_id: (sent, replies, interviews)
        for resume_id, sent, replies, interviews in db.execute(stmt).all()
        if resume_id is not None
    }

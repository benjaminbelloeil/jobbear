"""Tests for the ghosting job (services.ghosting.mark_ghosted).

Time is fixed: NOW is passed in, so nothing here depends on the real clock.
"""

from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    Application,
    ApplicationStatus,
    Company,
    EventSource,
    NextAction,
    StatusEvent,
)
from app.services.ghosting import mark_ghosted
from app.services.stats import get_summary
from tests.conftest import default_user

NOW = datetime(2026, 12, 15, 12, 0, tzinfo=UTC)
DAYS = 21


def _make(
    db: Session,
    company: Company,
    *,
    status: ApplicationStatus = ApplicationStatus.APPLIED,
    applied_at: date = date(2026, 10, 1),
    last_activity_at: datetime | None = None,
) -> Application:
    app = Application(
        user_id=company.user_id,
        company=company,
        position="Backend Engineer",
        status=status,
        next_action=NextAction.WAITING,
        applied_at=applied_at,
        last_activity_at=last_activity_at,
    )
    db.add(app)
    db.flush()
    return app


def _event_count(db: Session) -> int:
    return db.scalar(select(func.count()).select_from(StatusEvent)) or 0


def test_stale_applied_is_ghosted_with_a_system_event(
    db_session: Session, company: Company
) -> None:
    app = _make(db_session, company, last_activity_at=NOW - timedelta(days=30))

    assert mark_ghosted(db_session, NOW, DAYS) == 1

    assert app.status == ApplicationStatus.GHOSTED
    assert app.next_action == NextAction.NONE
    [event] = app.status_events
    assert event.from_status == ApplicationStatus.APPLIED
    assert event.to_status == ApplicationStatus.GHOSTED
    assert event.source == EventSource.SYSTEM
    assert event.note == "No response after 21 days"


def test_fresh_applied_is_not_ghosted(db_session: Session, company: Company) -> None:
    app = _make(db_session, company, last_activity_at=NOW - timedelta(days=DAYS - 1))

    assert mark_ghosted(db_session, NOW, DAYS) == 0

    assert app.status == ApplicationStatus.APPLIED
    assert _event_count(db_session) == 0


def test_exactly_n_days_counts_as_stale(db_session: Session, company: Company) -> None:
    """The rule is "N or more days ago", so the boundary itself is ghosted."""
    app = _make(db_session, company, last_activity_at=NOW - timedelta(days=DAYS))

    assert mark_ghosted(db_session, NOW, DAYS) == 1
    assert app.status == ApplicationStatus.GHOSTED


@pytest.mark.parametrize(
    "status",
    [s for s in ApplicationStatus if s != ApplicationStatus.APPLIED],
)
def test_non_applied_statuses_are_untouched(
    db_session: Session, company: Company, status: ApplicationStatus
) -> None:
    """Even when very stale: OA / INTERVIEWING / ... are never ghosted by this job."""
    app = _make(
        db_session,
        company,
        status=status,
        applied_at=date(2026, 1, 1),
        last_activity_at=NOW - timedelta(days=300),
    )

    assert mark_ghosted(db_session, NOW, DAYS) == 0

    assert app.status == status
    assert _event_count(db_session) == 0


def test_null_last_activity_falls_back_to_old_applied_at(
    db_session: Session, company: Company
) -> None:
    app = _make(db_session, company, applied_at=date(2026, 11, 1), last_activity_at=None)

    assert mark_ghosted(db_session, NOW, DAYS) == 1
    assert app.status == ApplicationStatus.GHOSTED


def test_null_last_activity_with_recent_applied_at_is_not_ghosted(
    db_session: Session, company: Company
) -> None:
    app = _make(db_session, company, applied_at=date(2026, 12, 10), last_activity_at=None)

    assert mark_ghosted(db_session, NOW, DAYS) == 0
    assert app.status == ApplicationStatus.APPLIED


def test_recent_activity_wins_over_old_applied_at(db_session: Session, company: Company) -> None:
    """applied_at is only the fallback: a recent last_activity_at keeps it alive."""
    app = _make(
        db_session,
        company,
        applied_at=date(2026, 9, 1),
        last_activity_at=NOW - timedelta(days=2),
    )

    assert mark_ghosted(db_session, NOW, DAYS) == 0
    assert app.status == ApplicationStatus.APPLIED


def test_second_run_ghosts_nothing_and_writes_no_new_events(
    db_session: Session, company: Company
) -> None:
    _make(db_session, company, last_activity_at=NOW - timedelta(days=30))
    _make(db_session, company, applied_at=date(2026, 10, 1), last_activity_at=None)
    _make(db_session, company, last_activity_at=NOW - timedelta(days=1))

    assert mark_ghosted(db_session, NOW, DAYS) == 2
    assert _event_count(db_session) == 2

    assert mark_ghosted(db_session, NOW, DAYS) == 0
    assert _event_count(db_session) == 2


def test_ghosted_application_is_not_a_reply_in_stats(db_session: Session, company: Company) -> None:
    _make(db_session, company, last_activity_at=NOW - timedelta(days=30))

    mark_ghosted(db_session, NOW, DAYS)

    summary = get_summary(db_session, default_user(db_session).id)
    assert summary.response_rate == 0.0
    assert summary.avg_days_to_first_response is None

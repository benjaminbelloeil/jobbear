"""Tests for app/services/stats.py (issue 3.4).

Each test checks one rule from the stats.py module docstring.
Build data through change_status, not by inserting StatusEvent rows by hand.
"""

from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy.orm import Session

from app.models import Application, ApplicationStatus, Company, EventSource, NextAction, User
from app.models.enums import ApplicationSource
from app.services.stats import get_by_source, get_summary, get_weekly
from app.services.status_rules import change_status
from tests.conftest import default_user

# --- helpers ---------------------------------------------------------------


def _make_application(
    db: Session,
    company: Company,
    applied_at: date,
    source: ApplicationSource = ApplicationSource.ATS,
) -> Application:
    """Create, add and flush one APPLIED application with the given applied_at."""
    app = Application(
        user_id=company.user_id,
        company=company,
        position="Backend Engineer",
        status=ApplicationStatus.APPLIED,
        next_action=NextAction.WAITING,
        applied_at=applied_at,
        source=source,
    )
    db.add(app)
    db.flush()
    return app


def _move(
    db: Session,
    app: Application,
    to: ApplicationStatus,
    source: EventSource = EventSource.MANUAL,
    at: datetime | None = None,
) -> None:
    """change_status, optionally pinning the event's occurred_at, then flush."""
    event = change_status(db, app, to, source)
    if at is not None:
        event.occurred_at = at
    db.flush()


def _this_monday() -> date:
    """This week's Monday, worked out the same way get_weekly does."""
    today = date.today()
    return today - timedelta(days=today.weekday())


APPLIED_ON = date(2026, 10, 1)


# --- get_summary -----------------------------------------------------------


def test_summary_empty_db_rates_are_zero_and_avg_is_none(db_session: Session) -> None:
    """No applications: every rate is 0.0, avg is None, nothing divides by zero."""
    summary = get_summary(db_session, default_user(db_session).id)

    assert summary.total == 0
    assert summary.response_rate == 0.0
    assert summary.oa_rate == 0.0
    assert summary.interview_rate == 0.0
    assert summary.avg_days_to_first_response is None


def test_summary_by_status_has_all_8_keys_with_zeros(db_session: Session, company: Company) -> None:
    """by_status always has every ApplicationStatus; unused ones are 0."""
    _make_application(db_session, company, APPLIED_ON)

    by_status = get_summary(db_session, default_user(db_session).id).by_status

    assert set(by_status) == set(ApplicationStatus)
    assert by_status[ApplicationStatus.APPLIED] == 1
    assert sum(by_status.values()) == 1


def test_summary_ghosted_is_not_a_response(db_session: Session, company: Company) -> None:
    """APPLIED -> GHOSTED (SYSTEM) does not raise response_rate."""
    app = _make_application(db_session, company, APPLIED_ON)
    _move(db_session, app, ApplicationStatus.GHOSTED, EventSource.SYSTEM)

    assert get_summary(db_session, default_user(db_session).id).response_rate == 0.0


def test_summary_withdrawn_is_not_a_response(db_session: Session, company: Company) -> None:
    """APPLIED -> WITHDRAWN is my move, not the company's: not a response."""
    app = _make_application(db_session, company, APPLIED_ON)
    _move(db_session, app, ApplicationStatus.WITHDRAWN)

    assert get_summary(db_session, default_user(db_session).id).response_rate == 0.0


def test_summary_applied_oa_rejected_still_counts_as_reached_oa(
    db_session: Session, company: Company
) -> None:
    """Ever reached OA counts, even if the current status is REJECTED."""
    app = _make_application(db_session, company, APPLIED_ON)
    _move(db_session, app, ApplicationStatus.OA)
    _move(db_session, app, ApplicationStatus.REJECTED)

    assert get_summary(db_session, default_user(db_session).id).oa_rate == 1.0


def test_summary_applied_oa_rejected_counts_as_response(
    db_session: Session, company: Company
) -> None:
    """The company answered (OA), so it is a response despite ending REJECTED."""
    app = _make_application(db_session, company, APPLIED_ON)
    _move(db_session, app, ApplicationStatus.OA)
    _move(db_session, app, ApplicationStatus.REJECTED)

    assert get_summary(db_session, default_user(db_session).id).response_rate == 1.0


def test_summary_late_reply_after_ghosted_counts_from_the_reply_not_the_ghosting(
    db_session: Session, company: Company
) -> None:
    """APPLIED -> GHOSTED -> INTERVIEWING: first reply is the INTERVIEWING event."""
    app = _make_application(db_session, company, APPLIED_ON)
    _move(
        db_session,
        app,
        ApplicationStatus.GHOSTED,
        EventSource.SYSTEM,
        at=datetime(2026, 10, 3, 12, tzinfo=UTC),
    )
    _move(
        db_session,
        app,
        ApplicationStatus.INTERVIEWING,
        at=datetime(2026, 10, 6, 12, tzinfo=UTC),
    )

    summary = get_summary(db_session, default_user(db_session).id)

    assert summary.response_rate == 1.0
    # 1 Oct -> 6 Oct is 5 days. Measured to the GHOSTED event it would be 2.
    assert summary.avg_days_to_first_response == pytest.approx(5.0)


def test_summary_imported_replies_count_for_rates_but_not_for_days_to_reply(
    db_session: Session, company: Company
) -> None:
    """A SYSTEM (imported) reply is real history for the rates, but its timestamp is the
    import time, so the average only uses replies with a real time (MANUAL / EMAIL)."""
    imported = _make_application(db_session, company, APPLIED_ON)
    _move(
        db_session,
        imported,
        ApplicationStatus.REJECTED,
        EventSource.SYSTEM,
        at=datetime(2026, 12, 15, 12, tzinfo=UTC),  # the day of the import: 75 days later
    )
    real = _make_application(db_session, company, APPLIED_ON)
    _move(db_session, real, ApplicationStatus.OA, at=datetime(2026, 10, 4, 12, tzinfo=UTC))

    summary = get_summary(db_session, default_user(db_session).id)

    assert summary.response_rate == 1.0  # both companies answered
    assert summary.avg_days_to_first_response == pytest.approx(3.0)  # only the real reply


def test_summary_avg_is_none_when_only_imported_replies_exist(
    db_session: Session, company: Company
) -> None:
    """Only imported replies: there is no real reply time, so the average is None, not 75."""
    app = _make_application(db_session, company, APPLIED_ON)
    _move(db_session, app, ApplicationStatus.REJECTED, EventSource.SYSTEM)

    assert get_summary(db_session, default_user(db_session).id).avg_days_to_first_response is None


def test_summary_avg_is_none_when_applications_have_no_replies(
    db_session: Session, company: Company
) -> None:
    """Applications exist but nobody replied: avg is None, not 0."""
    _make_application(db_session, company, APPLIED_ON)
    _make_application(db_session, company, APPLIED_ON)

    summary = get_summary(db_session, default_user(db_session).id)

    assert summary.total == 2
    assert summary.avg_days_to_first_response is None


# --- get_weekly ------------------------------------------------------------


def test_weekly_empty_week_shows_zero(db_session: Session, company: Company) -> None:
    """A week with no applications is still in the list, with 0."""
    monday = _this_monday()
    _make_application(db_session, company, monday)
    _make_application(db_session, company, monday - timedelta(weeks=2))

    weeks = get_weekly(db_session, default_user(db_session).id, weeks=3, goal=5).weeks

    assert [w.applications for w in weeks] == [1, 0, 1]


def test_weekly_oldest_week_comes_first(db_session: Session) -> None:
    """weeks[0] is the oldest Monday, weeks[-1] is this week's Monday."""
    weeks = get_weekly(db_session, default_user(db_session).id, weeks=6, goal=5).weeks

    assert weeks[0].week_start == _this_monday() - timedelta(weeks=5)
    assert weeks[-1].week_start == _this_monday()
    assert weeks[0].week_start < weeks[-1].week_start


def test_weekly_sunday_and_next_monday_are_different_weeks(
    db_session: Session, company: Company
) -> None:
    """A Sunday and the following Monday land in two different weeks."""
    monday = _this_monday()
    _make_application(db_session, company, monday - timedelta(days=1))  # last Sunday
    _make_application(db_session, company, monday)

    weeks = get_weekly(db_session, default_user(db_session).id, weeks=2, goal=5).weeks

    assert [w.applications for w in weeks] == [1, 1]


def test_weekly_returns_exactly_n_weeks_including_this_one(db_session: Session) -> None:
    """get_weekly(weeks=n) returns n rows, and the last one is the current week."""
    result = get_weekly(db_session, default_user(db_session).id, weeks=4, goal=7)

    assert len(result.weeks) == 4
    assert result.weeks[-1].week_start == _this_monday()
    assert all(w.goal == 7 for w in result.weeks)


# --- get_by_source ---------------------------------------------------------


def test_sources_rates_are_per_source_not_overall(db_session: Session, company: Company) -> None:
    """An ATS app with a reply and a REFERRAL app without one: 1.0 vs 0.0, not 0.5 each."""
    ats = _make_application(db_session, company, APPLIED_ON, ApplicationSource.ATS)
    _make_application(db_session, company, APPLIED_ON, ApplicationSource.REFERRAL)
    _move(db_session, ats, ApplicationStatus.INTERVIEWING)

    rows = {r.source: r for r in get_by_source(db_session, default_user(db_session).id)}

    assert rows[ApplicationSource.ATS].response_rate == 1.0
    assert rows[ApplicationSource.ATS].interview_rate == 1.0
    assert rows[ApplicationSource.REFERRAL].response_rate == 0.0
    assert rows[ApplicationSource.REFERRAL].applications == 1


def test_sources_lists_every_source_even_with_zero_applications(
    db_session: Session, company: Company
) -> None:
    """All 5 sources come back; the empty ones have 0 applications and 0.0 rates."""
    _make_application(db_session, company, APPLIED_ON, ApplicationSource.ATS)

    rows = get_by_source(db_session, default_user(db_session).id)

    assert [r.source for r in rows] == list(ApplicationSource)
    other = next(r for r in rows if r.source == ApplicationSource.OTHER)
    assert other.applications == 0
    assert other.response_rate == 0.0


def test_sources_one_app_with_many_reply_events_counts_once(
    db_session: Session, company: Company
) -> None:
    """Three reply events on one app: response_rate is 1.0, not 3.0 (count distinct)."""
    app = _make_application(db_session, company, APPLIED_ON)
    _move(db_session, app, ApplicationStatus.OA)
    _move(db_session, app, ApplicationStatus.INTERVIEWING)
    _move(db_session, app, ApplicationStatus.OFFER)

    ats = next(
        r
        for r in get_by_source(db_session, default_user(db_session).id)
        if r.source == ApplicationSource.ATS
    )

    assert ats.response_rate == 1.0
    assert ats.interview_rate == 1.0


def test_stats_count_only_the_users_own_applications(
    db_session: Session, company: Company, other_user: User
) -> None:
    _make_application(db_session, company, date(2026, 10, 1))
    theirs = Company(name="Elsewhere", user_id=other_user.id)
    db_session.add(theirs)
    for _ in range(3):
        _make_application(db_session, theirs, date(2026, 10, 1))

    mine = get_summary(db_session, company.user_id)
    others = get_summary(db_session, other_user.id)

    assert (mine.total, others.total) == (1, 3)

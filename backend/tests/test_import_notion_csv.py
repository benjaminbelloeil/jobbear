"""Tests for the Notion CSV import script. Fixture data uses made-up companies only."""

from datetime import UTC, date, datetime
from pathlib import Path

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    Application,
    ApplicationSource,
    ApplicationStatus,
    Company,
    EventSource,
    NextAction,
    StatusEvent,
)
from app.scripts import import_notion_csv
from app.scripts.import_notion_csv import (
    ImportReport,
    MissingColumnsError,
    applied_moment,
    details_from_row,
    import_csv,
    parse_notion_date,
    parse_website,
    registrable_domain,
    repair_imported_dates,
    status_path,
)
from app.services.status_rules import change_status
from tests.conftest import default_user

FIXTURE = Path(__file__).parent / "fixtures" / "notion_export.csv"
HEADER = "Company,Position,Status,Next Action,Application Date\n"


def run_import(db: Session, csv_path: Path, dry_run: bool = False) -> ImportReport:
    """import_csv into the standard test account."""
    return import_csv(db, csv_path, default_user(db).id, dry_run=dry_run)


def _write_csv(tmp_path: Path, body: str, header: str = HEADER) -> Path:
    path = tmp_path / "export.csv"
    # Notion exports carry a UTF-8 byte-order mark; mimic that.
    path.write_text(header + body, encoding="utf-8-sig")
    return path


def _count(db: Session, model: type[Application] | type[Company] | type[StatusEvent]) -> int:
    return db.scalar(select(func.count()).select_from(model)) or 0


def _app(db: Session, position: str) -> Application:
    return db.scalars(select(Application).where(Application.position == position)).one()


def test_happy_path_creates_companies_applications_and_events(db_session: Session) -> None:
    report = run_import(db_session, FIXTURE)

    assert report.created == 5
    assert report.duplicates == 0
    assert report.skipped == 0
    assert report.warnings == []
    # "nimbus widgets" on the last row reuses "Nimbus Widgets" from the first.
    assert report.companies_created == 4
    assert _count(db_session, Company) == 4

    applied = _app(db_session, "Backend Engineer")
    assert applied.status == ApplicationStatus.APPLIED
    assert applied.next_action == NextAction.WAITING
    assert applied.applied_at == date(2026, 9, 3)
    assert applied.source == ApplicationSource.OTHER
    assert applied.last_activity_at is not None
    assert applied.last_activity_at.date() == date(2026, 9, 3)
    [creation] = applied.status_events
    assert creation.from_status is None
    assert creation.to_status == ApplicationStatus.APPLIED
    assert creation.source == EventSource.SYSTEM
    assert creation.note == "Imported from Notion"

    interviewing = _app(db_session, "Platform Engineer")
    assert interviewing.status == ApplicationStatus.INTERVIEWING
    assert interviewing.next_action == NextAction.PREPARE_INTERVIEW


def test_non_applied_status_walks_allowed_transitions(db_session: Session) -> None:
    run_import(db_session, FIXTURE)

    accepted = _app(db_session, "Software Engineer Intern")
    assert accepted.status == ApplicationStatus.ACCEPTED
    # Empty Next Action falls back to the status default.
    assert accepted.next_action == NextAction.NONE
    events = db_session.scalars(
        select(StatusEvent)
        .where(StatusEvent.application_id == accepted.id)
        .order_by(StatusEvent.occurred_at, StatusEvent.id)
    ).all()
    assert [(e.from_status, e.to_status) for e in events] == [
        (None, ApplicationStatus.APPLIED),
        (ApplicationStatus.APPLIED, ApplicationStatus.OFFER),
        (ApplicationStatus.OFFER, ApplicationStatus.ACCEPTED),
    ]
    assert all(e.source == EventSource.SYSTEM for e in events)


def test_unknown_status_is_skipped_with_row_warning(db_session: Session, tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path,
        'Nimbus Widgets,Backend Engineer,Applied,Waiting,"September 3, 2026"\n'
        'Quartz Labs,Platform Engineer,Phone Screen,Waiting,"September 4, 2026"\n',
    )

    report = run_import(db_session, csv_path)

    assert report.created == 1
    assert report.skipped == 1
    assert report.warnings == [(3, "unknown Status 'Phone Screen', row skipped")]
    assert _count(db_session, Application) == 1


def test_unknown_next_action_keeps_row_with_default(db_session: Session, tmp_path: Path) -> None:
    csv_path = _write_csv(tmp_path, 'Orbitly,QA Engineer,Offer,Celebrate,"October 2, 2026"\n')

    report = run_import(db_session, csv_path)

    assert report.created == 1
    assert report.warnings == [(2, "unknown Next Action 'Celebrate', using default")]
    assert _app(db_session, "QA Engineer").next_action == NextAction.DECIDE


def test_bad_date_and_blank_company_are_skipped(db_session: Session, tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path,
        "Nimbus Widgets,Backend Engineer,Applied,Waiting,sometime last fall\n"
        ',Platform Engineer,Applied,Waiting,"September 4, 2026"\n',
    )

    report = run_import(db_session, csv_path)

    assert report.created == 0
    assert report.skipped == 2
    assert [row for row, _ in report.warnings] == [2, 3]


def test_rerun_is_idempotent(db_session: Session) -> None:
    run_import(db_session, FIXTURE)
    events_after_first = _count(db_session, StatusEvent)

    second = run_import(db_session, FIXTURE)

    assert second.created == 0
    assert second.duplicates == 5
    assert second.companies_created == 0
    assert _count(db_session, Application) == 5
    assert _count(db_session, Company) == 4
    assert _count(db_session, StatusEvent) == events_after_first


def test_duplicate_rows_in_same_file_are_skipped(db_session: Session, tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path,
        'Nimbus Widgets,Backend Engineer,Applied,Waiting,"September 3, 2026"\n'
        'NIMBUS WIDGETS,backend engineer,Applied,Waiting,"September 3, 2026"\n',
    )

    report = run_import(db_session, csv_path)

    assert report.created == 1
    assert report.duplicates == 1


def test_existing_company_is_reused(db_session: Session, company: Company, tmp_path: Path) -> None:
    csv_path = _write_csv(tmp_path, 'ACME,Backend Engineer,Applied,Waiting,"September 3, 2026"\n')

    report = run_import(db_session, csv_path)

    assert report.companies_created == 0
    assert _app(db_session, "Backend Engineer").company_id == company.id


def test_dry_run_writes_nothing(db_session: Session) -> None:
    report = run_import(db_session, FIXTURE, dry_run=True)

    assert report.created == 5
    assert _count(db_session, Company) == 0
    assert _count(db_session, Application) == 0
    assert _count(db_session, StatusEvent) == 0


def test_missing_column_raises_clear_error(db_session: Session, tmp_path: Path) -> None:
    csv_path = _write_csv(tmp_path, "Nimbus Widgets,Applied\n", header="Company,Status\n")

    with pytest.raises(MissingColumnsError, match="Position, Application Date"):
        run_import(db_session, csv_path)


def test_main_dry_run_prints_summary(
    db_session: Session, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr("app.db.SessionLocal", lambda: db_session)

    exit_code = import_notion_csv.main([str(FIXTURE), "--dry-run"])

    assert exit_code == 0
    assert "[dry run] would create 5 application(s)" in capsys.readouterr().out
    assert _count(db_session, Application) == 0


def test_main_missing_file_exits_2(tmp_path: Path) -> None:
    assert import_notion_csv.main([str(tmp_path / "nope.csv")]) == 2


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("September 3, 2026", date(2026, 9, 3)),
        ("Sep 3, 2026", date(2026, 9, 3)),
        ("2026-09-03", date(2026, 9, 3)),
        ("09/03/2026", date(2026, 9, 3)),
        ("September 3, 2026 → September 5, 2026", date(2026, 9, 3)),
        ("  September  3, 2026 ", date(2026, 9, 3)),
        ("", None),
        ("next Tuesday", None),
    ],
)
def test_parse_notion_date(raw: str, expected: date | None) -> None:
    assert parse_notion_date(raw) == expected


def test_status_path_reaches_every_status() -> None:
    assert status_path(ApplicationStatus.APPLIED) == []
    assert status_path(ApplicationStatus.ACCEPTED) == [
        ApplicationStatus.OFFER,
        ApplicationStatus.ACCEPTED,
    ]
    for status in ApplicationStatus:
        path = status_path(status)
        assert (path[-1] if path else ApplicationStatus.APPLIED) == status


# --- dates (click-through bugs: "Last activity" was the import day, "Applied" a day early) ---


def test_non_applied_import_keeps_last_activity_at_the_applied_date(db_session: Session) -> None:
    """change_status stamps "now"; the import must put the known date back."""
    run_import(db_session, FIXTURE)

    rejected = _app(db_session, "Data Engineer")

    assert rejected.status == ApplicationStatus.REJECTED
    assert rejected.last_activity_at == applied_moment(rejected.applied_at)


def test_creation_event_is_at_noon_utc_on_the_applied_day(db_session: Session) -> None:
    """Midnight UTC showed the evening before west of UTC; noon stays on the same day."""
    run_import(db_session, FIXTURE)

    app = _app(db_session, "Backend Engineer")
    (created,) = [e for e in app.status_events if e.from_status is None]

    assert created.occurred_at == datetime(2026, 9, 3, 12, tzinfo=UTC)


def _break_dates_like_the_old_import(db: Session, app: Application) -> None:
    """Recreate what the old import wrote: last activity = import time, applied at 00:00 UTC."""
    app.last_activity_at = datetime(2026, 12, 15, 17, 39, tzinfo=UTC)
    for event in app.status_events:
        if event.from_status is None:
            event.occurred_at = datetime.combine(app.applied_at, datetime.min.time(), tzinfo=UTC)
    db.flush()


def test_repair_fixes_old_imports_and_second_run_changes_nothing(db_session: Session) -> None:
    run_import(db_session, FIXTURE)
    app = _app(db_session, "Data Engineer")
    _break_dates_like_the_old_import(db_session, app)

    first = repair_imported_dates(db_session)
    second = repair_imported_dates(db_session)

    assert first == (1, 1)
    assert second == (0, 0)
    db_session.refresh(app)
    assert app.last_activity_at == applied_moment(app.applied_at)


def test_repair_dry_run_reports_but_writes_nothing(db_session: Session) -> None:
    run_import(db_session, FIXTURE)
    app = _app(db_session, "Data Engineer")
    _break_dates_like_the_old_import(db_session, app)
    db_session.commit()

    assert repair_imported_dates(db_session, dry_run=True) == (1, 1)
    db_session.refresh(app)
    assert app.last_activity_at == datetime(2026, 12, 15, 17, 39, tzinfo=UTC)


def test_repair_skips_applications_changed_by_hand_after_the_import(db_session: Session) -> None:
    run_import(db_session, FIXTURE)
    app = _app(db_session, "Platform Engineer")  # INTERVIEWING
    change_status(db_session, app, ApplicationStatus.OFFER, EventSource.MANUAL)
    _break_dates_like_the_old_import(db_session, app)
    by_hand = app.last_activity_at

    repair_imported_dates(db_session)

    db_session.refresh(app)
    assert app.last_activity_at == by_hand


def test_main_repair_dates_needs_no_csv(
    db_session: Session, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr("app.db.SessionLocal", lambda: db_session)

    assert import_notion_csv.main(["--repair-dates", "--dry-run"]) == 0
    assert "Would fix 0 application(s)" in capsys.readouterr().out


# --- Extra columns: Website, Region, Salary, Needs Sponsorship, OA ---------------------

EXTRA_HEADER = (
    "Company,Position,Status,Next Action,Application Date,"
    "Website,Region,Salary,Needs Sponsorship,OA\n"
)


@pytest.mark.parametrize(
    ("host", "expected"),
    [
        ("careers.nimbuswidgets.com", "nimbuswidgets.com"),
        ("nimbuswidgets.com", "nimbuswidgets.com"),
        ("jobs.quartz.co.uk", "quartz.co.uk"),
        ("vagas.quartz.com.br", "quartz.com.br"),
        ("WWW.Quartz.IO.", "quartz.io"),
    ],
)
def test_registrable_domain(host: str, expected: str) -> None:
    assert registrable_domain(host) == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        # The employer's own site: link plus company website and domain.
        (
            "https://careers.nimbuswidgets.com/jobs/42",
            (
                "https://careers.nimbuswidgets.com/jobs/42",
                "https://careers.nimbuswidgets.com",
                "nimbuswidgets.com",
            ),
        ),
        # ATS and job sites: the link is kept, the company fields are not.
        (
            "https://job-boards.greenhouse.io/nimbus/jobs/1",
            ("https://job-boards.greenhouse.io/nimbus/jobs/1", None, None),
        ),
        (
            "https://jobs.ashbyhq.com/quartz/abc",
            ("https://jobs.ashbyhq.com/quartz/abc", None, None),
        ),
        (
            "https://nimbus.wd5.myworkdayjobs.com/x",
            ("https://nimbus.wd5.myworkdayjobs.com/x", None, None),
        ),
        (
            "https://www.google.com/search?q=job",
            ("https://www.google.com/search?q=job", None, None),
        ),
        # Not a link at all.
        ("", (None, None, None)),
        ("nimbuswidgets.com/jobs", (None, None, None)),
        ("mailto:jobs@nimbuswidgets.com", (None, None, None)),
        ("https://x.com/" + "a" * 1000, (None, None, None)),
    ],
)
def test_parse_website(raw: str, expected: tuple[str | None, str | None, str | None]) -> None:
    assert parse_website(raw) == expected


def test_region_and_notes_from_row() -> None:
    details = details_from_row(
        {"Region": "EU", "Salary": "€43,200", "Needs Sponsorship": "yes", "OA": "Passed"}
    )
    assert details.location == "EU"
    assert details.remote is False
    assert details.notes == (
        "From Notion:\nSalary: €43,200\nNeeds sponsorship: Yes\nOnline assessment: Passed"
    )

    remote = details_from_row({"Region": "Remote", "Needs Sponsorship": "Unknown"})
    assert remote.location is None
    assert remote.remote is True
    assert remote.notes is None  # "Unknown" says nothing

    assert details_from_row({"Region": "Other"}).location is None


def test_new_row_gets_link_location_notes_and_company_domain(
    db_session: Session, tmp_path: Path
) -> None:
    csv_path = _write_csv(
        tmp_path,
        'Nimbus Widgets,Backend Engineer,Applied,Waiting,"September 3, 2026",'
        'https://careers.nimbuswidgets.com/jobs/42,US,"€90,000",No,\n',
        header=EXTRA_HEADER,
    )

    run_import(db_session, csv_path)

    app = _app(db_session, "Backend Engineer")
    assert app.job_url == "https://careers.nimbuswidgets.com/jobs/42"
    assert app.location == "US"
    assert app.notes == "From Notion:\nSalary: €90,000\nNeeds sponsorship: No"
    assert app.company.domain == "nimbuswidgets.com"
    assert app.company.website == "https://careers.nimbuswidgets.com"


def test_ats_link_never_becomes_the_company_domain(db_session: Session, tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path,
        'Quartz Labs,Platform Engineer,Applied,Waiting,"September 4, 2026",'
        "https://job-boards.greenhouse.io/quartz/jobs/7,EU,,,\n",
        header=EXTRA_HEADER,
    )

    run_import(db_session, csv_path)

    app = _app(db_session, "Platform Engineer")
    assert app.job_url == "https://job-boards.greenhouse.io/quartz/jobs/7"
    assert app.company.domain is None
    assert app.company.website is None


def test_rerun_backfills_old_imports_without_overwriting(
    db_session: Session, tmp_path: Path
) -> None:
    # First import: the old export shape, no extra columns.
    run_import(
        db_session,
        _write_csv(
            tmp_path,
            'Nimbus Widgets,Backend Engineer,Applied,Waiting,"September 3, 2026"\n'
            'Quartz Labs,Platform Engineer,Applied,Waiting,"September 4, 2026"\n',
        ),
    )
    edited = _app(db_session, "Platform Engineer")
    edited.location = "Lisbon"  # changed by hand since the import
    db_session.flush()

    full = _write_csv(
        tmp_path,
        'Nimbus Widgets,Backend Engineer,Applied,Waiting,"September 3, 2026",'
        "https://nimbuswidgets.com/jobs/42,US,,,\n"
        'Quartz Labs,Platform Engineer,Applied,Waiting,"September 4, 2026",'
        ",EU,,,\n",
        header=EXTRA_HEADER,
    )
    report = run_import(db_session, full)

    assert report.created == 0
    assert report.duplicates == 2
    assert report.filled == 1  # Quartz had nothing new to fill: its location was set by hand
    nimbus = _app(db_session, "Backend Engineer")
    assert nimbus.job_url == "https://nimbuswidgets.com/jobs/42"
    assert nimbus.location == "US"
    assert nimbus.company.domain == "nimbuswidgets.com"
    assert _app(db_session, "Platform Engineer").location == "Lisbon"

    # Third run: everything is filled, so nothing changes.
    assert run_import(db_session, full).filled == 0


def test_existing_company_domain_is_kept(
    db_session: Session, company: Company, tmp_path: Path
) -> None:
    csv_path = _write_csv(
        tmp_path,
        'Acme,Backend Engineer,Applied,Waiting,"September 3, 2026",'
        "https://careers.acme-corp.net/1,,,,\n",
        header=EXTRA_HEADER,
    )

    run_import(db_session, csv_path)

    assert company.domain == "acme.com"
    assert company.website == "https://careers.acme-corp.net"


def test_backfill_dry_run_writes_nothing(db_session: Session, tmp_path: Path) -> None:
    run_import(
        db_session,
        _write_csv(
            tmp_path, 'Nimbus Widgets,Backend Engineer,Applied,Waiting,"September 3, 2026"\n'
        ),
    )
    full = _write_csv(
        tmp_path,
        'Nimbus Widgets,Backend Engineer,Applied,Waiting,"September 3, 2026",'
        "https://nimbuswidgets.com/jobs/42,US,,,\n",
        header=EXTRA_HEADER,
    )

    report = run_import(db_session, full, dry_run=True)

    assert report.filled == 1
    assert "would fill missing details on 1" in report.summary(dry_run=True)
    db_session.expire_all()
    assert _app(db_session, "Backend Engineer").job_url is None


def test_jobright_is_a_job_board_and_fills_an_unknown_source(
    db_session: Session, tmp_path: Path
) -> None:
    header = "Company,Position,Status,Application Date,Source\n"
    run_import(
        db_session,
        _write_csv(tmp_path, 'Nimbus,Engineer,Applied,"September 3, 2026",Mystery\n', header),
    )
    assert _app(db_session, "Engineer").source == ApplicationSource.OTHER

    report = run_import(
        db_session,
        _write_csv(tmp_path, 'Nimbus,Engineer,Applied,"September 3, 2026",Jobright\n', header),
    )

    assert report.filled == 1
    assert _app(db_session, "Engineer").source == ApplicationSource.ATS


def test_a_chosen_source_is_never_replaced(db_session: Session, tmp_path: Path) -> None:
    header = "Company,Position,Status,Application Date,Source\n"
    run_import(
        db_session,
        _write_csv(tmp_path, 'Nimbus,Engineer,Applied,"September 3, 2026",Referral\n', header),
    )
    run_import(
        db_session,
        _write_csv(tmp_path, 'Nimbus,Engineer,Applied,"September 3, 2026",Jobright\n', header),
    )
    assert _app(db_session, "Engineer").source == ApplicationSource.REFERRAL

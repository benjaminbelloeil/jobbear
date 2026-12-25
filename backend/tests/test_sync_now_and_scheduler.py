"""Tests for POST /emails/sync (5.3), the shared sync lock, and create_scheduler (5.4).

No real AI API is ever called: `make_classifier` is replaced with a fake (or with one that
fails the test if it runs), and `SessionLocal` points at the test session.
"""

import logging
import threading
from collections.abc import Iterator
from contextlib import nullcontext
from datetime import UTC, timedelta

import pytest
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.interval import IntervalTrigger
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.integrations.classifier import Classifier, ClassifierConfigError
from app.integrations.gmail_client import GmailNotConnectedError
from app.jobs import scheduler
from app.main import app
from app.models import Application, ApplicationStatus, Email, SyncRun, User
from app.schemas.email import EmailSyncResult
from app.services.gmail_sync import GmailFetchResult
from tests.test_email_sync import INTERVIEW, fake_classifier, make_email


@pytest.fixture
def sync_db(db_session: Session, monkeypatch: pytest.MonkeyPatch) -> Session:
    """Point the sync job at the test session, never at the real database."""
    monkeypatch.setattr(scheduler, "SessionLocal", lambda: nullcontext(db_session))
    return db_session


@pytest.fixture
def stub_sync(monkeypatch: pytest.MonkeyPatch) -> None:
    """A sync that touches neither the database nor an AI: returns empty counts."""
    monkeypatch.setattr(scheduler, "sync_emails", lambda *a, **k: EmailSyncResult())
    monkeypatch.setattr(scheduler, "make_classifier", lambda _settings: fake_classifier({})[0])
    monkeypatch.setattr(scheduler, "SessionLocal", lambda: nullcontext(None))
    monkeypatch.setattr(scheduler, "record_sync_run", lambda *a, **k: None)


@pytest.fixture
def no_classifier(monkeypatch: pytest.MonkeyPatch) -> None:
    """Fail the test if the sync builds a classifier (it shouldn't get that far)."""

    def make(_settings: object) -> Classifier:
        raise AssertionError("the sync must not start")

    monkeypatch.setattr(scheduler, "make_classifier", make)


@pytest.fixture
def held_lock() -> Iterator[None]:
    """Hold the sync lock for the test, as a running sync would."""
    assert scheduler._sync_lock.acquire(blocking=False)
    try:
        yield
    finally:
        scheduler._sync_lock.release()


# --- POST /emails/sync ---


def test_sync_now_returns_the_sync_result(
    client: TestClient,
    sync_db: Session,
    application: Application,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    classify, calls = fake_classifier(INTERVIEW)
    monkeypatch.setattr(scheduler, "make_classifier", lambda _settings: classify)
    make_email(sync_db, "Interview invitation")

    response = client.post("/emails/sync")

    assert response.status_code == 200
    assert response.json() == {
        "fetched": 0,
        "fetch_error": None,
        "processed": 1,
        "matched": 1,
        "created": 0,
        "auto_updated": 1,
        "needs_review": 0,
        "errors": 0,
        "stopped_early": False,
        "over_limit": 0,
    }
    assert calls == ["Interview invitation"]
    sync_db.refresh(application)
    assert application.status == ApplicationStatus.INTERVIEWING
    assert not scheduler._sync_lock.locked()


def test_sync_now_only_touches_your_own_email(
    client: TestClient,
    sync_db: Session,
    other_user: User,
    auth_settings: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    classify, calls = fake_classifier({})
    monkeypatch.setattr(scheduler, "make_classifier", lambda _settings: classify)
    make_email(sync_db, "Mine")
    theirs = make_email(sync_db, "Theirs", user_id=other_user.id)

    response = client.post("/emails/sync")

    assert response.status_code == 200
    assert response.json()["processed"] == 1
    assert calls == ["Mine"]  # the other account's email never reached the AI
    sync_db.refresh(theirs)
    assert theirs.processed_at is None  # still waiting for the schedule, or their own click


def test_sync_now_returns_409_while_a_sync_holds_the_lock(
    client: TestClient, no_classifier: None, held_lock: None
) -> None:
    response = client.post("/emails/sync")

    assert response.status_code == 409
    assert response.json() == {"detail": "Sync already running."}


def test_sync_now_returns_409_while_another_sync_is_really_running(
    client: TestClient, stub_sync: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A real second thread mid-sync, like the scheduler running when the button is clicked."""
    started, finish = threading.Event(), threading.Event()

    def slow_sync(*_args: object, **_kwargs: object) -> EmailSyncResult:
        started.set()
        assert finish.wait(timeout=5)
        return EmailSyncResult()

    monkeypatch.setattr(scheduler, "sync_emails", slow_sync)
    background = threading.Thread(target=scheduler.run_email_sync)
    background.start()
    try:
        assert started.wait(timeout=5)
        response = client.post("/emails/sync")
    finally:
        finish.set()
        background.join(timeout=5)

    assert response.status_code == 409
    # Once the first sync is done, the button works again.
    assert client.post("/emails/sync").status_code == 200


def test_lock_is_released_when_the_sync_raises(
    stub_sync: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken_sync(*_args: object, **_kwargs: object) -> EmailSyncResult:
        raise RuntimeError("database went away")

    monkeypatch.setattr(scheduler, "sync_emails", broken_sync)

    with pytest.raises(RuntimeError):
        scheduler.run_email_sync()

    assert not scheduler._sync_lock.locked()


def test_missing_api_key_gives_503_and_releases_the_lock(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    def make(_settings: object) -> Classifier:
        raise ClassifierConfigError("GEMINI_API_KEY is not set (see .env.example)")

    monkeypatch.setattr(scheduler, "make_classifier", make)

    response = client.post("/emails/sync")

    assert response.status_code == 503
    assert "GEMINI_API_KEY" in response.json()["detail"]
    assert not scheduler._sync_lock.locked()


def test_sync_now_needs_a_token(anon_client: TestClient, no_classifier: None) -> None:
    response = anon_client.post("/emails/sync")

    assert response.status_code == 401


def test_sync_now_works_with_a_real_token(
    anon_client: TestClient, auth_headers: dict[str, str], stub_sync: None
) -> None:
    response = anon_client.post("/emails/sync", headers=auth_headers)

    assert response.status_code == 200


# --- The scheduled jobs ---


def test_scheduled_sync_skips_quietly_when_a_sync_keeps_running(
    no_classifier: None,
    held_lock: None,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    monkeypatch.setattr(scheduler, "SCHEDULED_SYNC_WAIT_SECONDS", 0.01)
    with caplog.at_level(logging.INFO, logger=scheduler.__name__):
        scheduler.scheduled_email_sync()  # doesn't raise

    assert "skipped" in caplog.text
    assert not any(r.levelno >= logging.WARNING for r in caplog.records)


def test_scheduled_sync_logs_and_swallows_errors(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    def make(_settings: object) -> Classifier:
        raise ClassifierConfigError("ANTHROPIC_API_KEY is not set")

    monkeypatch.setattr(scheduler, "make_classifier", make)

    with caplog.at_level(logging.ERROR, logger=scheduler.__name__):
        scheduler.scheduled_email_sync()  # doesn't raise

    assert "Scheduled email sync failed" in caplog.text
    assert not scheduler._sync_lock.locked()


def test_scheduled_sync_never_logs_email_text(
    sync_db: Session,
    application: Application,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    classify, _ = fake_classifier(INTERVIEW, fail_on=frozenset({"Interview invitation"}))
    monkeypatch.setattr(scheduler, "make_classifier", lambda _settings: classify)
    email = make_email(sync_db, "Interview invitation")

    with caplog.at_level(logging.DEBUG):
        scheduler.scheduled_email_sync()

    assert "failed for email" in caplog.text  # the failure was logged...
    assert email.snippet is not None
    assert email.snippet not in caplog.text  # ...without the email's text


def test_scheduled_ghosting_logs_and_swallows_errors(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    def broken() -> int:
        raise RuntimeError("database went away")

    monkeypatch.setattr(scheduler, "run_ghosting", broken)

    with caplog.at_level(logging.ERROR, logger=scheduler.__name__):
        scheduler.scheduled_ghosting()  # doesn't raise

    assert "Scheduled ghosting failed" in caplog.text


def test_scheduled_ghosting_runs_the_ghosting_pass(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setattr(scheduler, "run_ghosting", lambda: 3)

    with caplog.at_level(logging.INFO, logger=scheduler.__name__):
        scheduler.scheduled_ghosting()

    assert "3 application(s) marked ghosted" in caplog.text


# --- create_scheduler ---


def test_create_scheduler_registers_both_jobs(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "gmail_sync_interval_minutes", 15)

    sched = scheduler.create_scheduler()

    assert not sched.running  # main.py's lifespan starts it
    assert sched.timezone == UTC
    jobs = {job.id: job for job in sched.get_jobs()}
    assert set(jobs) == {"email_sync", "ghosting", "missing_postings"}

    sync = jobs["email_sync"]
    assert sync.func is scheduler.scheduled_email_sync
    assert isinstance(sync.trigger, IntervalTrigger)
    assert sync.trigger.interval == timedelta(minutes=15)

    ghosting = jobs["ghosting"]
    assert ghosting.func is scheduler.scheduled_ghosting
    assert isinstance(ghosting.trigger, CronTrigger)
    fields = {f.name: str(f) for f in ghosting.trigger.fields}
    assert (fields["hour"], fields["minute"]) == (str(scheduler.GHOSTING_HOUR_UTC), "0")
    assert fields["day"] == "*"  # every day
    assert ghosting.trigger.timezone == UTC

    for job in jobs.values():
        assert job.max_instances == 1
        assert job.coalesce is True
        assert job.misfire_grace_time is not None and job.misfire_grace_time > 0


def test_create_scheduler_starts_and_stops() -> None:
    """Started for real: next run times get computed, and shutdown stops the thread."""
    sched = scheduler.create_scheduler()
    sched.start(paused=True)  # paused: no job may actually fire during the test
    try:
        assert len(sched.get_jobs()) == 3
    finally:
        sched.shutdown(wait=False)
    assert not sched.running


# --- App startup ---


def test_app_starts_without_scheduler_when_disabled(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "scheduler_enabled", False)

    def must_not_run() -> None:
        raise AssertionError("scheduler must not be created when disabled")

    monkeypatch.setattr(scheduler, "create_scheduler", must_not_run)

    with TestClient(app) as test_client:  # runs the lifespan
        response = test_client.get("/openapi.json")

    assert response.status_code == 200


def test_app_starts_and_stops_scheduler_when_enabled(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[str] = []

    class FakeScheduler:
        def start(self) -> None:
            calls.append("start")

        def shutdown(self, wait: bool = True) -> None:
            calls.append("shutdown")

    monkeypatch.setattr(settings, "scheduler_enabled", True)
    monkeypatch.setattr(scheduler, "create_scheduler", FakeScheduler)

    with TestClient(app):
        assert calls == ["start"]

    assert calls == ["start", "shutdown"]


# --- Gmail fetch inside the sync -------------------------------------------------------


def test_gmail_off_fetches_nothing(sync_db: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "gmail_enabled", False)
    monkeypatch.setattr(
        scheduler, "load_credentials", lambda *a, **k: pytest.fail("must not touch Gmail")
    )

    result = scheduler.run_email_sync(classify=fake_classifier({})[0])

    assert (result.fetched, result.fetch_error) == (0, None)


def test_expired_gmail_login_is_reported_and_stored_emails_still_sync(
    sync_db: Session, monkeypatch: pytest.MonkeyPatch, application: Application
) -> None:
    monkeypatch.setattr(settings, "gmail_enabled", True)

    def not_connected(*_a: object, **_k: object) -> None:
        raise GmailNotConnectedError("Gmail is not connected")

    monkeypatch.setattr(scheduler, "load_credentials", not_connected)
    make_email(sync_db, "Interview invitation")
    classify, _calls = fake_classifier(INTERVIEW)

    result = scheduler.run_email_sync(classify=classify)

    assert result.fetch_error == "Gmail is not connected"
    assert result.processed == 1


def test_only_the_owners_click_fetches_gmail(
    sync_db: Session,
    user: User,
    other_user: User,
    auth_settings: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The Gmail login on the server is the owner's; a customer's click must not use it."""
    monkeypatch.setattr(settings, "gmail_enabled", True)
    monkeypatch.setattr(scheduler, "load_credentials", lambda *a, **k: object())
    monkeypatch.setattr(scheduler, "build_gmail_service", lambda _c: object())
    monkeypatch.setattr(scheduler, "fetch_gmail", lambda *a, **k: GmailFetchResult(fetched=2))
    classify = fake_classifier({})[0]

    assert scheduler.run_email_sync(classify=classify, user=other_user).fetched == 0
    assert scheduler.run_email_sync(classify=classify, user=user).fetched == 2
    assert scheduler.run_email_sync(classify=classify).fetched == 2  # the schedule


def test_gmail_fetch_crash_is_contained(sync_db: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "gmail_enabled", True)
    monkeypatch.setattr(scheduler, "load_credentials", lambda *a, **k: object())
    monkeypatch.setattr(scheduler, "build_gmail_service", lambda _c: object())

    def boom(*_a: object, **_k: object) -> None:
        raise TimeoutError("google is slow")

    monkeypatch.setattr(scheduler, "fetch_gmail", boom)

    result = scheduler.run_email_sync(classify=fake_classifier({})[0])

    assert result.fetch_error == "Gmail fetch failed (TimeoutError); see the server log."
    assert "google is slow" not in result.fetch_error


def test_each_sync_is_recorded_for_the_status_page(
    sync_db: Session, application: Application
) -> None:
    make_email(sync_db, "Interview invitation")
    classify, _calls = fake_classifier(INTERVIEW)

    scheduler.run_email_sync(classify=classify)

    run = sync_db.scalars(select(SyncRun)).one()
    assert (run.processed, run.auto_updated, run.fetch_error) == (1, 1, None)


def test_a_customers_click_is_not_the_servers_last_sync(
    sync_db: Session, user: User, other_user: User, auth_settings: None
) -> None:
    """Otherwise one customer's click would hide a stopped schedule on the status page."""
    classify = fake_classifier({})[0]

    scheduler.run_email_sync(classify=classify, user=other_user)
    assert sync_db.scalars(select(SyncRun)).all() == []

    scheduler.run_email_sync(classify=classify, user=user)
    assert len(sync_db.scalars(select(SyncRun)).all()) == 1


def test_the_schedule_waits_for_a_click_instead_of_skipping(
    stub_sync: None, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """A click covers one account, so skipping would leave everyone else waiting."""
    monkeypatch.setattr(scheduler, "SCHEDULED_SYNC_WAIT_SECONDS", 5)
    assert scheduler._sync_lock.acquire(blocking=False)  # someone's click is running
    release = threading.Timer(0.1, scheduler._sync_lock.release)
    release.start()

    with caplog.at_level(logging.INFO, logger=scheduler.__name__):
        scheduler.scheduled_email_sync()
    release.join()

    assert "skipped" not in caplog.text
    assert not scheduler._sync_lock.locked()


# --- Sorting an email as soon as it arrives ---


def test_arriving_emails_share_one_pass_a_few_seconds_later(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sched = scheduler.create_scheduler()
    sched.start(paused=True)
    monkeypatch.setattr(scheduler, "active_scheduler", sched)
    try:
        for _ in range(3):
            scheduler.sort_soon()
        jobs = [job for job in sched.get_jobs() if job.id == scheduler.NEW_EMAIL_JOB_ID]
        assert len(jobs) == 1
        assert jobs[0].func is scheduler.sort_new_email
        # A second pass may queue behind a running one, whose list was read too early.
        assert jobs[0].max_instances == 2
    finally:
        sched.shutdown(wait=False)


def test_storing_an_email_asks_for_a_pass_and_a_duplicate_does_not(
    anon_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    asked: list[bool] = []
    monkeypatch.setattr("app.api.emails.sort_soon", lambda: asked.append(True))
    monkeypatch.setattr(settings, "inbound_email_secret", "s")
    payload = {
        "message_id": "<new@example.com>",
        "sender": "a@b.com",
        "received_at": "2026-12-23T10:00:00Z",
    }
    for _ in range(2):
        anon_client.post("/emails/inbound", json=payload, headers={"X-Inbound-Secret": "s"})
    assert asked == [True]


def test_sorting_new_email_is_not_the_servers_scheduled_sync(
    sync_db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    """It must not fetch Gmail, nor count as "Last sync" and hide a stopped schedule."""
    make_email(sync_db, "Interview invitation")
    monkeypatch.setattr(scheduler, "make_classifier", lambda _s: fake_classifier(INTERVIEW)[0])

    def must_not_fetch(*_args: object) -> tuple[int, str | None]:
        raise AssertionError("Gmail belongs to the scheduled sync")

    monkeypatch.setattr(scheduler, "fetch_gmail_now", must_not_fetch)
    scheduler.sort_new_email()

    assert sync_db.scalars(select(Email.processed_at)).one() is not None
    assert sync_db.scalars(select(SyncRun)).all() == []

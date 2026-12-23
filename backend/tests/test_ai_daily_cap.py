"""AI_DAILY_LIMIT_PER_USER: one account's flood of email can't spend everyone's AI budget."""

from datetime import timedelta

import pytest
from sqlalchemy.orm import Session

from app.config import settings
from app.models import SyncRun, User
from app.services.email_sync import sync_emails
from app.services.review_queue import list_review_queue
from tests.test_email_sync import INTERVIEW, NOW, THRESHOLD, fake_classifier, make_email


@pytest.fixture
def other_user(db_session: Session) -> User:
    user = User(email="flood@example.com")
    db_session.add(user)
    db_session.commit()
    return user


@pytest.fixture(autouse=True)
def limit_of_two(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "ai_daily_limit_per_user", 2)


def test_emails_over_the_limit_wait_in_the_review_queue(
    db_session: Session, other_user: User
) -> None:
    emails = [
        make_email(
            db_session,
            f"Mail {i}",
            user_id=other_user.id,
            received_at=NOW - timedelta(hours=5 - i),
        )
        for i in range(4)
    ]
    classify, calls = fake_classifier({})

    result = sync_emails(db_session, classify, threshold=THRESHOLD, now=NOW)

    assert calls == ["Mail 0", "Mail 1"]  # the oldest first
    assert (result.processed, result.over_limit, result.errors) == (2, 2, 0)
    assert emails[2].processed_at is None
    waiting = {email.subject for email in list_review_queue(db_session, other_user.id)}
    assert {"Mail 2", "Mail 3"} <= waiting


def test_one_accounts_flood_does_not_stop_the_others(db_session: Session, other_user: User) -> None:
    for i in range(5):
        make_email(
            db_session, f"Flood {i}", user_id=other_user.id, received_at=NOW - timedelta(hours=9)
        )
    make_email(db_session, "Interview invitation")
    classify, calls = fake_classifier(INTERVIEW)

    sync_emails(db_session, classify, threshold=THRESHOLD, now=NOW)

    assert calls.count("Interview invitation") == 1
    assert len(calls) == 3


def test_the_limit_counts_earlier_syncs_and_frees_up_after_a_day(db_session: Session) -> None:
    for i in range(3):
        make_email(db_session, f"Mail {i}", received_at=NOW - timedelta(hours=5 - i))
    classify, calls = fake_classifier({})

    sync_emails(db_session, classify, threshold=THRESHOLD, now=NOW)
    sync_emails(db_session, classify, threshold=THRESHOLD, now=NOW + timedelta(hours=1))
    assert len(calls) == 2

    sync_emails(db_session, classify, threshold=THRESHOLD, now=NOW + timedelta(hours=25))
    assert calls == ["Mail 0", "Mail 1", "Mail 2"]


def test_failed_calls_use_up_the_limit_within_a_sync(db_session: Session) -> None:
    for i in range(3):
        make_email(db_session, f"Bad {i}", received_at=NOW - timedelta(hours=5 - i))
    classify, calls = fake_classifier({}, fail_on=frozenset({"Bad 0", "Bad 1", "Bad 2"}))

    result = sync_emails(db_session, classify, threshold=THRESHOLD, now=NOW)

    assert len(calls) == 2
    assert (result.errors, result.over_limit) == (2, 1)


def test_zero_means_no_limit(db_session: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "ai_daily_limit_per_user", 0)
    for i in range(4):
        make_email(db_session, f"Mail {i}")
    classify, calls = fake_classifier({})

    result = sync_emails(db_session, classify, threshold=THRESHOLD, now=NOW)

    assert len(calls) == 4
    assert result.over_limit == 0


def test_the_status_page_row_is_still_recorded(db_session: Session) -> None:
    """SyncRun has no over_limit column; saving the counts must not trip over it."""
    from app.jobs.scheduler import record_sync_run

    make_email(db_session, "Mail")
    classify, _ = fake_classifier({})
    record_sync_run(
        db_session, sync_emails(db_session, classify, threshold=THRESHOLD, now=NOW), NOW
    )
    assert db_session.query(SyncRun).count() == 1

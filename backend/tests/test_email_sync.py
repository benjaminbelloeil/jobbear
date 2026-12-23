"""Tests for the email sync pass (services.email_sync and jobs.scheduler.run_email_sync).

No real AI API is ever called: every test passes a fake classifier that returns a fixed
answer per subject (or raises). Time is fixed with NOW.
"""

from contextlib import nullcontext
from datetime import UTC, datetime, timedelta
from itertools import count

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations.classifier import ClassificationResult, Classifier
from app.jobs import scheduler
from app.models import (
    Application,
    ApplicationStatus,
    Company,
    Email,
    EmailClassification,
    EventSource,
    NextAction,
    StatusEvent,
)
from app.schemas.email import EmailSyncResult
from app.services.email_sync import MAX_CONSECUTIVE_FAILURES, sync_emails
from tests.conftest import default_user

NOW = datetime(2026, 12, 15, 12, 0, tzinfo=UTC)
THRESHOLD = 0.8
ACME_SENDER = "Acme Recruiting <jobs@acme.com>"  # matches the `company` fixture by domain
STRANGER = "Someone <hello@unknown-startup.io>"  # matches no company
BODY = "Body text that must never end up in a log."

INTERVIEW = {"Interview invitation": (EmailClassification.INTERVIEW_INVITE, 0.95)}

_message_ids = count(1)


class ProviderDownError(Exception):
    """Stands in for an SDK error (network, 5xx, bad key)."""


def fake_classifier(
    answers: dict[str, tuple[EmailClassification, float]],
    *,
    fail_on: frozenset[str] = frozenset(),
) -> tuple[Classifier, list[str]]:
    """A classifier keyed on subject, plus the list of subjects it was called with.

    Unknown subjects get the "unsure" answer (OTHER, 0.0); subjects in `fail_on` raise.
    """
    calls: list[str] = []

    def classify(subject: str, snippet: str) -> ClassificationResult:
        calls.append(subject)
        if subject in fail_on:
            raise ProviderDownError("503 from the provider")
        label, confidence = answers.get(subject, (EmailClassification.OTHER, 0.0))
        return ClassificationResult(classification=label, confidence=confidence)

    return classify, calls


def make_email(
    db: Session,
    subject: str,
    *,
    sender: str = ACME_SENDER,
    received_at: datetime = NOW - timedelta(hours=1),
    processed_at: datetime | None = None,
    reviewed_at: datetime | None = None,
    user_id: int | None = None,
) -> Email:
    email = Email(
        user_id=user_id if user_id is not None else default_user(db).id,
        message_id=f"<test-{next(_message_ids)}@example.com>",
        sender=sender,
        subject=subject,
        snippet=BODY,
        received_at=received_at,
        processed_at=processed_at,
        reviewed_at=reviewed_at,
    )
    db.add(email)
    # Commit, like intake does: the sync rolls back a failed email, and a rollback would
    # also undo setup rows that were only flushed. (In the test fixture a commit is a
    # SAVEPOINT release, so the test still leaves nothing behind.)
    db.commit()
    return email


def run(db: Session, classify: Classifier) -> EmailSyncResult:
    return sync_emails(db, classify, threshold=THRESHOLD, now=NOW)


def events_for(db: Session, application: Application) -> list[StatusEvent]:
    return list(db.scalars(select(StatusEvent).where(StatusEvent.application_id == application.id)))


# --- Auto-update ---------------------------------------------------------------------------


def test_confident_matched_email_updates_status_and_links_the_event(
    db_session: Session, application: Application
) -> None:
    email = make_email(db_session, "Interview invitation")
    classify, _ = fake_classifier(INTERVIEW)

    result = run(db_session, classify)

    assert (result.processed, result.matched, result.auto_updated, result.needs_review) == (
        1,
        1,
        1,
        0,
    )
    assert application.status == ApplicationStatus.INTERVIEWING
    assert application.next_action == NextAction.PREPARE_INTERVIEW
    (event,) = events_for(db_session, application)
    assert event.source == EventSource.EMAIL
    assert event.email_id == email.id
    assert (event.from_status, event.to_status) == (
        ApplicationStatus.APPLIED,
        ApplicationStatus.INTERVIEWING,
    )
    assert email.application_id == application.id
    assert email.classification == EmailClassification.INTERVIEW_INVITE
    assert email.confidence == 0.95
    assert email.processed_at == NOW
    # Dated when the email arrived, not when the sync ran: reply-time stats rely on it.
    assert event.occurred_at == email.received_at
    assert application.last_activity_at == email.received_at


def test_exactly_at_threshold_counts_as_confident(
    db_session: Session, application: Application
) -> None:
    make_email(db_session, "Your assessment")
    classify, _ = fake_classifier({"Your assessment": (EmailClassification.OA_INVITE, THRESHOLD)})

    assert run(db_session, classify).auto_updated == 1
    assert application.status == ApplicationStatus.OA


# --- Left for review -----------------------------------------------------------------------


def test_low_confidence_is_stored_but_left_for_review(
    db_session: Session, application: Application
) -> None:
    email = make_email(db_session, "Quick update")
    classify, _ = fake_classifier({"Quick update": (EmailClassification.REJECTION, 0.55)})

    result = run(db_session, classify)

    assert (result.processed, result.auto_updated, result.needs_review) == (1, 0, 1)
    assert application.status == ApplicationStatus.APPLIED
    assert events_for(db_session, application) == []
    assert email.application_id == application.id
    assert email.classification == EmailClassification.REJECTION
    assert email.confidence == 0.55
    assert email.processed_at == NOW
    assert email.reviewed_at is None


def test_unmatched_email_is_left_for_review_even_when_confident(
    db_session: Session, application: Application
) -> None:
    email = make_email(db_session, "We regret to inform you", sender=STRANGER)
    classify, _ = fake_classifier(
        {"We regret to inform you": (EmailClassification.REJECTION, 0.99)}
    )

    result = run(db_session, classify)

    assert (result.processed, result.matched, result.needs_review) == (1, 0, 1)
    assert email.application_id is None
    assert email.classification == EmailClassification.REJECTION
    assert email.processed_at == NOW
    assert application.status == ApplicationStatus.APPLIED


@pytest.mark.parametrize("label", [EmailClassification.CONFIRMATION, EmailClassification.OTHER])
def test_confirmation_and_other_never_change_status(
    db_session: Session, application: Application, label: EmailClassification
) -> None:
    email = make_email(db_session, "Thanks for applying")
    classify, _ = fake_classifier({"Thanks for applying": (label, 1.0)})

    result = run(db_session, classify)

    assert (result.auto_updated, result.needs_review) == (0, 0)  # settled: nothing to change
    assert application.status == ApplicationStatus.APPLIED
    assert events_for(db_session, application) == []
    assert email.processed_at == NOW


def test_invalid_transition_is_left_for_review_not_an_error(
    db_session: Session, company: Company
) -> None:
    # OFFER -> OA is not in ALLOWED_TRANSITIONS: an assessment invite for an application
    # that already has an offer contradicts the status, so a human decides.
    application = Application(
        user_id=company.user_id,
        company=company,
        position="Backend Engineer",
        status=ApplicationStatus.OFFER,
        next_action=NextAction.DECIDE,
        applied_at=NOW.date(),
    )
    db_session.add(application)
    email = make_email(db_session, "Your coding assessment")
    classify, _ = fake_classifier({"Your coding assessment": (EmailClassification.OA_INVITE, 0.99)})

    result = run(db_session, classify)

    assert (result.processed, result.auto_updated, result.needs_review, result.errors) == (
        1,
        0,
        1,
        0,
    )
    assert application.status == ApplicationStatus.OFFER
    assert events_for(db_session, application) == []
    assert email.application_id == application.id
    assert email.processed_at == NOW


# --- Failures ------------------------------------------------------------------------------


def test_api_error_leaves_that_email_unprocessed_and_the_others_still_run(
    db_session: Session, application: Application
) -> None:
    first = make_email(db_session, "Interview invitation", received_at=NOW - timedelta(hours=3))
    broken = make_email(db_session, "Broken one", received_at=NOW - timedelta(hours=2))
    last = make_email(
        db_session, "Newsletter", sender=STRANGER, received_at=NOW - timedelta(hours=1)
    )
    classify, _ = fake_classifier(INTERVIEW, fail_on=frozenset({"Broken one"}))

    result = run(db_session, classify)

    assert (result.processed, result.errors, result.stopped_early) == (2, 1, False)
    assert first.processed_at == NOW
    assert last.processed_at == NOW
    assert broken.processed_at is None
    assert broken.classification is None
    assert broken.application_id is None
    # The email before the failure kept its status change (one commit per email).
    assert application.status == ApplicationStatus.INTERVIEWING


def test_failed_email_is_retried_on_the_next_run(
    db_session: Session, application: Application
) -> None:
    email = make_email(db_session, "Interview invitation")

    down, _ = fake_classifier(INTERVIEW, fail_on=frozenset({"Interview invitation"}))
    assert run(db_session, down).errors == 1
    assert email.processed_at is None

    up, _ = fake_classifier(INTERVIEW)
    assert run(db_session, up).auto_updated == 1
    assert email.processed_at == NOW
    assert application.status == ApplicationStatus.INTERVIEWING


def test_run_stops_after_several_failures_in_a_row(
    db_session: Session, application: Application
) -> None:
    subjects = [f"Email {i}" for i in range(MAX_CONSECUTIVE_FAILURES + 2)]
    for i, subject in enumerate(subjects):
        make_email(db_session, subject, received_at=NOW - timedelta(minutes=100 - i))
    classify, calls = fake_classifier({}, fail_on=frozenset(subjects))

    result = run(db_session, classify)

    assert result.stopped_early is True
    assert result.errors == MAX_CONSECUTIVE_FAILURES
    assert result.processed == 0
    assert calls == subjects[:MAX_CONSECUTIVE_FAILURES]  # the provider is not hammered
    pending = db_session.scalars(select(Email).where(Email.processed_at.is_(None))).all()
    assert len(pending) == len(subjects)


def test_email_body_is_never_logged(
    db_session: Session, application: Application, caplog: pytest.LogCaptureFixture
) -> None:
    make_email(db_session, "Broken one")
    make_email(db_session, "Interview invitation")
    classify, _ = fake_classifier(INTERVIEW, fail_on=frozenset({"Broken one"}))

    with caplog.at_level("DEBUG"):
        run(db_session, classify)

    assert BODY not in caplog.text


# --- What gets picked up -------------------------------------------------------------------


def test_already_processed_and_reviewed_emails_are_skipped(
    db_session: Session, application: Application
) -> None:
    make_email(db_session, "Old one", processed_at=NOW - timedelta(days=1))
    make_email(db_session, "Human already decided", reviewed_at=NOW - timedelta(days=1))
    classify, calls = fake_classifier({})

    assert run(db_session, classify).processed == 0
    assert calls == []


def test_emails_are_processed_oldest_first(db_session: Session, application: Application) -> None:
    make_email(db_session, "Second", received_at=NOW - timedelta(hours=1))
    make_email(db_session, "First", received_at=NOW - timedelta(hours=2))
    classify, calls = fake_classifier({})

    run(db_session, classify)

    assert calls == ["First", "Second"]


def test_second_run_processes_nothing(db_session: Session, application: Application) -> None:
    make_email(db_session, "Interview invitation")
    classify, calls = fake_classifier(INTERVIEW)

    run(db_session, classify)
    second = run(db_session, classify)

    assert second.processed == 0
    assert calls == ["Interview invitation"]
    assert len(events_for(db_session, application)) == 1


def test_an_email_already_linked_keeps_its_application(
    db_session: Session, application: Application
) -> None:
    # The sender matches nothing, but the email was linked before the sync ran.
    email = make_email(db_session, "Interview invitation", sender=STRANGER)
    email.application = application
    db_session.commit()
    classify, _ = fake_classifier(INTERVIEW)

    # It keeps its link, but a stranger's email changes no status by itself (known_sender).
    assert run(db_session, classify).auto_updated == 0
    assert email.application_id == application.id


def test_three_sample_emails_one_update_two_for_review(
    db_session: Session, application: Application
) -> None:
    """The issue's acceptance case: confident match, unsure match, no match."""
    make_email(db_session, "Interview invitation", received_at=NOW - timedelta(hours=3))
    make_email(db_session, "Quick update", received_at=NOW - timedelta(hours=2))
    make_email(db_session, "We regret", sender=STRANGER, received_at=NOW - timedelta(hours=1))
    classify, _ = fake_classifier(
        {
            **INTERVIEW,
            "Quick update": (EmailClassification.REJECTION, 0.5),
            "We regret": (EmailClassification.REJECTION, 0.99),
        }
    )

    result = run(db_session, classify)

    assert (result.processed, result.matched, result.auto_updated, result.needs_review) == (
        3,
        2,
        1,
        2,
    )


# --- The job wrapper -----------------------------------------------------------------------


def test_run_email_sync_uses_the_given_classifier_and_clock(
    db_session: Session, application: Application, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Point the job at the test session, never at the real database.
    monkeypatch.setattr(scheduler, "SessionLocal", lambda: nullcontext(db_session))

    def no_real_classifier(_settings: object) -> Classifier:
        raise AssertionError("make_classifier must not run when a classifier is given")

    monkeypatch.setattr(scheduler, "make_classifier", no_real_classifier)
    email = make_email(db_session, "Interview invitation")
    classify, _ = fake_classifier(INTERVIEW)

    result = scheduler.run_email_sync(classify=classify, now=NOW)

    assert result.auto_updated == 1
    assert email.processed_at == NOW


def test_old_email_never_reopens_a_closed_application(
    db_session: Session, company: Company
) -> None:
    # REJECTED -> OA is allowed (a late reply), but this OA email predates the rejection.
    application = Application(
        user_id=company.user_id,
        company=company,
        position="Backend Engineer",
        status=ApplicationStatus.REJECTED,
        next_action=NextAction.NONE,
        applied_at=(NOW - timedelta(days=90)).date(),
    )
    application.status_events.append(
        StatusEvent(
            from_status=ApplicationStatus.APPLIED,
            to_status=ApplicationStatus.REJECTED,
            source=EventSource.MANUAL,
            occurred_at=NOW - timedelta(days=10),
        )
    )
    db_session.add(application)
    make_email(db_session, "Your coding assessment", received_at=NOW - timedelta(days=60))
    classify, _ = fake_classifier({"Your coding assessment": (EmailClassification.OA_INVITE, 0.99)})

    result = run(db_session, classify)

    assert (result.matched, result.auto_updated, result.needs_review) == (1, 0, 0)
    assert application.status == ApplicationStatus.REJECTED

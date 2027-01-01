"""Emails that print the job's number: "(ID: 10000001)". The number says which job it is.

The real case: a company sent "Keep track of your application" for eleven jobs with much alike
titles. They were folded into four applications marked "Applied, waiting". Three days later it
wrote that none of the eleven was finished, and all of those emails landed in the Inbox.
"""

from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.integrations.classifier import ClassificationResult
from app.models import (
    Application,
    ApplicationStatus,
    Company,
    Email,
    EmailClassification,
    EventSource,
    NextAction,
    StatusEvent,
    User,
)
from app.schemas.email import EmailSyncResult
from app.services import unfinished_emails
from app.services.email_sync import sync_emails
from app.services.job_numbers import job_number, own_numbers
from app.services.review_queue import dismiss_review, list_review_queue
from app.services.same_application import application_by_number, waiting_reminders
from app.services.unfinished_emails import file_unfinished
from tests.conftest import default_user

START = datetime(2026, 12, 28, 13, 0, tzinfo=UTC)
LATER = START + timedelta(days=3)
SENDER = "noreply@mail.nimbus.jobs <noreply@mail.nimbus.jobs>"
TRACK = "Thank you for your interest in {role} (ID: {number}). You can check the status here."
INCOMPLETE = "Your application for the position of {role} (ID: {number}) is incomplete."
SUBMITTED = (
    "Thank you for applying to Nimbus! We received your application for {role} (ID: {number})."
)
REJECTED = "Thank you for applying for the {role} (ID: {number}) position. We chose others."
GENERAL, DATABASE = "Software Engineer, Early Career", "Software Engineer (Database) Early Career"


def store(
    db: Session,
    template: str,
    role: str,
    number: int,
    at: datetime,
    *,
    sender: str = SENDER,
    application: Application | None = None,
) -> Email:
    body = template.format(role=role, number=number)
    email = Email(
        user_id=default_user(db).id,
        application=application,
        message_id=f"<{number}-{at.timestamp()}@nimbus.jobs>",
        sender=sender,
        subject="Your Nimbus job application",
        snippet=body,
        body_text=body,
        links=[],
        received_at=at,
    )
    db.add(email)
    db.commit()
    return email


def sync(
    db: Session, role: str, label: EmailClassification = EmailClassification.CONFIRMATION
) -> EmailSyncResult:
    result = ClassificationResult(
        classification=label, confidence=0.97, company_guess="Nimbus", position_guess=role
    )
    return sync_emails(db, lambda _s, _t: result, threshold=0.8, now=LATER)


def receive(
    db: Session,
    template: str,
    role: str,
    number: int,
    at: datetime,
    label: EmailClassification = EmailClassification.CONFIRMATION,
    *,
    sender: str = SENDER,
) -> Email:
    email = store(db, template, role, number, at, sender=sender)
    sync(db, role, label)
    return email


def applications(db: Session) -> list[Application]:
    return list(db.scalars(select(Application).order_by(Application.id)))


def waiting(db: Session) -> list[Email]:
    return list_review_queue(db, default_user(db).id)


def merged(db: Session) -> tuple[Application, Email]:
    """Two jobs in one application, as they were stored before numbers were read."""
    receive(db, TRACK, GENERAL, 10000001, START)
    (application,) = applications(db)
    other = store(
        db, TRACK, DATABASE, 10000002, START + timedelta(minutes=1), application=application
    )
    other.classification, other.confidence = EmailClassification.CONFIRMATION, 0.97
    other.position_guess, other.processed_at = DATABASE, START
    db.commit()
    return application, other


@pytest.mark.parametrize(
    ("text", "number"),
    [
        ("the position of Engineer< (ID: 10000001) is incomplete", "10000001"),
        ("Engineer (Job ID: R-104412)", "R-104412"),
        ("Requisition ID: 2027-55121. Thanks", "2027-55121"),
        ("Engineer (ID: 10000001). Again: (ID: 10000001)", "10000001"),
        ("Engineer (ID: 10000001) or Analyst (ID: 10000002)", None),  # a list of jobs
        ("Your candidate ID: 10000001", None),  # the person's, the same for every job
        ("Your application ID: 10000001", None),
        ("Your candidate (ID: 10000001)", None),
        ("Your application (ID: 10000001) for Engineer", None),
        ("Your application (Job ID: 10000001) for Engineer", "10000001"),
        ("Call 10000001", None),
    ],
)
def test_reading_the_number(text: str, number: str | None) -> None:
    assert job_number(Email(subject="Hello", body_text=text)) == number


def test_two_numbers_are_two_jobs_however_alike_the_titles(db_session: Session) -> None:
    receive(db_session, TRACK, GENERAL, 10000001, START)
    receive(db_session, TRACK, GENERAL, 10000002, START + timedelta(minutes=1))
    assert len(applications(db_session)) == 2


def test_an_unfinished_email_finds_its_job_and_asks_nothing(db_session: Session) -> None:
    receive(db_session, TRACK, GENERAL, 10000001, START)
    receive(db_session, TRACK, "Data Analyst", 10000005, START)
    email = receive(db_session, INCOMPLETE, GENERAL, 10000001, LATER)

    first, second = applications(db_session)
    assert email.application_id == first.id
    assert first.next_action == NextAction.FINISH_APPLICATION
    assert second.next_action == NextAction.WAITING
    assert waiting(db_session) == []


def test_it_stays_out_of_the_inbox_once_the_user_finished(db_session: Session) -> None:
    receive(db_session, TRACK, GENERAL, 10000001, START)
    receive(db_session, INCOMPLETE, GENERAL, 10000001, LATER)
    (application,) = applications(db_session)
    application.next_action = NextAction.WAITING
    db_session.commit()
    assert waiting(db_session) == []


def test_it_is_not_put_on_the_only_other_job_there(db_session: Session) -> None:
    receive(db_session, TRACK, "Software Engineer", 10000003, START)
    email = receive(db_session, INCOMPLETE, "Software Engineer, Compiler", 10000004, LATER)

    (application,) = applications(db_session)
    assert email.application_id is None
    assert application.next_action == NextAction.WAITING
    assert waiting(db_session) == [email]  # a job JobBear never saw: still the user's call


def test_a_rejection_closes_the_job_with_its_number(db_session: Session) -> None:
    receive(db_session, TRACK, GENERAL, 10000001, START)
    receive(db_session, TRACK, GENERAL, 10000002, START)
    receive(db_session, REJECTED, GENERAL, 10000002, LATER, EmailClassification.REJECTION)
    assert [a.status for a in applications(db_session)] == [
        ApplicationStatus.APPLIED,
        ApplicationStatus.REJECTED,
    ]


def test_a_rejection_never_closes_a_job_with_another_number(db_session: Session) -> None:
    receive(db_session, TRACK, "Software Engineer", 10000003, START)
    role = "Software Engineer, Compiler"
    email = receive(db_session, REJECTED, role, 10000004, LATER, EmailClassification.REJECTION)
    (application,) = applications(db_session)
    assert application.status == ApplicationStatus.APPLIED
    assert waiting(db_session) == [email]


def test_a_stranger_who_knows_the_number_changes_nothing(db_session: Session) -> None:
    receive(db_session, TRACK, GENERAL, 10000001, START)
    email = receive(db_session, INCOMPLETE, GENERAL, 10000001, LATER, sender="x@stranger.example")
    (application,) = applications(db_session)
    assert application.next_action == NextAction.WAITING
    assert waiting(db_session) == [email]


def test_the_number_can_be_in_the_subject_only(db_session: Session) -> None:
    first = store(db_session, "Thank you for applying to Nimbus.", GENERAL, 10000001, START)
    first.subject = f"{GENERAL} (ID: 10000001) at Nimbus"
    db_session.commit()
    sync(db_session, GENERAL)
    receive(db_session, TRACK, GENERAL, 10000002, START)
    email = receive(db_session, INCOMPLETE, GENERAL, 10000001, LATER)
    assert email.application_id == applications(db_session)[0].id
    assert waiting(db_session) == []


def test_applying_again_after_a_rejection_is_a_new_application(db_session: Session) -> None:
    receive(db_session, TRACK, GENERAL, 10000001, START)
    rejected_at = START + timedelta(days=1)
    receive(db_session, REJECTED, GENERAL, 10000001, rejected_at, EmailClassification.REJECTION)
    receive(db_session, TRACK, GENERAL, 10000001, LATER)
    assert [a.status for a in applications(db_session)] == [
        ApplicationStatus.REJECTED,
        ApplicationStatus.APPLIED,
    ]


@pytest.mark.parametrize(("name", "found"), [("Nimbus", True), ("Cumulus", False)])
def test_a_shared_sender_must_name_the_company(db_session: Session, name: str, found: bool) -> None:
    shared = "no-reply@greenhouse.io"
    receive(db_session, TRACK + " Nimbus", GENERAL, 10000001, START, sender=shared)
    email = store(db_session, INCOMPLETE, GENERAL, 10000001, LATER, sender=shared)
    email.subject = f"Your {name} job application"
    (application,) = applications(db_session)
    assert application_by_number(db_session, email) == (application if found else None)


def test_a_dismissed_email_does_not_lend_its_number(db_session: Session) -> None:
    application, other = merged(db_session)
    other.reviewed_at = START  # dismissed: the wrong link stayed
    db_session.commit()
    email = receive(db_session, REJECTED, DATABASE, 10000002, LATER, EmailClassification.REJECTION)
    assert own_numbers(application) == {"10000001"}
    assert application.status == ApplicationStatus.APPLIED
    assert waiting(db_session) == [email]


# --- Jobs that were folded into another one ---


def test_a_job_folded_into_another_gets_its_own_application(db_session: Session) -> None:
    application, other = merged(db_session)
    email = receive(db_session, INCOMPLETE, DATABASE, 10000002, LATER)

    first, second = applications(db_session)
    assert first.id == application.id
    assert first.next_action == NextAction.WAITING
    assert (second.position, second.next_action) == (DATABASE, NextAction.FINISH_APPLICATION)
    assert second.company_id == first.company_id
    assert second.applied_at == START.date()
    assert other.application_id == email.application_id == second.id
    assert waiting(db_session) == []


def test_an_email_the_user_reviewed_is_not_moved(db_session: Session) -> None:
    application, other = merged(db_session)
    other.reviewed_at = START
    db_session.commit()
    email = receive(db_session, INCOMPLETE, DATABASE, 10000002, LATER)
    assert applications(db_session) == [application]
    assert other.application_id == application.id
    assert waiting(db_session) == [email]


def test_an_email_that_is_already_linked_is_not_moved(db_session: Session) -> None:
    application, _ = merged(db_session)
    email = store(db_session, INCOMPLETE, DATABASE, 10000002, LATER, application=application)
    sync(db_session, DATABASE)
    assert len(applications(db_session)) == 1
    assert email.application_id == application.id


def test_an_email_that_changed_a_status_stays_where_it_is(db_session: Session) -> None:
    application, other = merged(db_session)
    db_session.add(
        StatusEvent(
            application=application,
            from_status=ApplicationStatus.APPLIED,
            to_status=ApplicationStatus.OA,
            source=EventSource.EMAIL,
            occurred_at=START,
            email_id=other.id,
        )
    )
    db_session.commit()
    email = receive(db_session, INCOMPLETE, DATABASE, 10000002, LATER)
    assert len(applications(db_session)) == 1
    assert waiting(db_session) == [email]


def test_an_application_the_user_typed_in_is_never_split(db_session: Session) -> None:
    user_id = default_user(db_session).id
    typed = Application(
        user_id=user_id,
        company=Company(name="Nimbus", user_id=user_id),
        position=GENERAL,
        applied_at=date(2026, 12, 28),
        status=ApplicationStatus.APPLIED,
    )
    db_session.add(typed)
    receive(db_session, TRACK, GENERAL, 10000001, START)
    receive(db_session, INCOMPLETE, GENERAL, 10000001, LATER)
    assert applications(db_session) == [typed]
    assert typed.next_action == NextAction.FINISH_APPLICATION


# --- A reminder that waited in the Inbox until the job was submitted ---


def test_a_confirmation_clears_the_reminder_that_waited(db_session: Session) -> None:
    reminder = receive(db_session, INCOMPLETE, GENERAL, 10000001, START)
    other = receive(db_session, INCOMPLETE, DATABASE, 10000002, START)
    assert waiting(db_session) == [other, reminder]

    receive(db_session, SUBMITTED, GENERAL, 10000001, LATER)
    (application,) = applications(db_session)
    assert reminder.application_id == application.id
    assert application.next_action == NextAction.WAITING  # submitted: nothing left to finish
    assert waiting(db_session) == [other]  # another number is another job


def test_a_receipt_minutes_after_the_reminder_does_not_finish_it(db_session: Session) -> None:
    receive(db_session, INCOMPLETE, GENERAL, 10000001, START)
    receive(db_session, TRACK, GENERAL, 10000001, START + timedelta(minutes=5))
    (application,) = applications(db_session)
    assert application.next_action == NextAction.FINISH_APPLICATION
    assert waiting(db_session) == []


def test_a_reminder_from_after_the_confirmation_is_not_cleared_by_it(db_session: Session) -> None:
    reminder = receive(db_session, INCOMPLETE, GENERAL, 10000001, LATER)
    receive(db_session, SUBMITTED, GENERAL, 10000001, START)  # synced late
    (application,) = applications(db_session)
    assert reminder.application_id == application.id
    assert application.next_action == NextAction.FINISH_APPLICATION


def test_a_confirmation_leaves_a_dismissed_reminder_alone(db_session: Session) -> None:
    reminder = receive(db_session, INCOMPLETE, GENERAL, 10000001, START)
    dismiss_review(db_session, reminder.user_id, reminder.id)
    receive(db_session, SUBMITTED, GENERAL, 10000001, LATER)
    (application,) = applications(db_session)
    assert reminder.application_id is None
    assert application.next_action == NextAction.WAITING


def test_an_answer_given_during_the_sync_wins(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    reminder = receive(db_session, INCOMPLETE, GENERAL, 10000001, START)

    def answered_right_after(db: Session, email: Email, application: Application) -> list[Email]:
        found = waiting_reminders(db, email, application)
        # Straight to the database, like another request: this session still has the old row.
        db.execute(
            update(Email)
            .where(Email.id == reminder.id)
            .values(reviewed_at=LATER)
            .execution_options(synchronize_session=False)
        )
        return found

    monkeypatch.setattr(unfinished_emails, "waiting_reminders", answered_right_after)
    receive(db_session, SUBMITTED, GENERAL, 10000001, LATER)
    db_session.refresh(reminder)
    assert (reminder.application_id, reminder.reviewed_at) == (None, LATER)


def test_a_confirmation_leaves_a_strangers_reminder_waiting(db_session: Session) -> None:
    reminder = receive(
        db_session, INCOMPLETE, GENERAL, 10000001, START, sender="x@stranger.example"
    )
    receive(db_session, SUBMITTED, GENERAL, 10000001, LATER)
    assert reminder.application_id is None
    assert waiting(db_session) == [reminder]


def test_a_confirmation_leaves_another_users_reminder_alone(db_session: Session) -> None:
    other_user = User(email="other@example.com")
    db_session.add(other_user)
    db_session.flush()
    reminder = receive(db_session, INCOMPLETE, GENERAL, 10000001, START)
    reminder.user_id = other_user.id
    db_session.commit()
    receive(db_session, SUBMITTED, GENERAL, 10000001, LATER)
    assert reminder.application_id is None


# --- Emails that were already waiting when this rule came ---


def stuck(db: Session, role: str, number: int, application: Application | None = None) -> Email:
    """An unfinished email as the old rules left it: read, unsure, waiting in the Inbox."""
    email = store(db, INCOMPLETE, role, number, LATER, application=application)
    email.classification, email.confidence = EmailClassification.CONFIRMATION, 0.4
    email.company_guess, email.position_guess, email.processed_at = "Nimbus", role, LATER
    db.commit()
    return email


def test_filing_clears_the_emails_already_waiting(db_session: Session) -> None:
    application, _ = merged(db_session)
    own, folded = stuck(db_session, GENERAL, 10000001), stuck(db_session, DATABASE, 10000002)
    wrong = stuck(db_session, "Software Engineer, Compiler", 10000004, application)

    assert len(file_unfinished(db_session, dry_run=True).lines) == 3  # one line per email
    assert len(applications(db_session)) == 1

    file_unfinished(db_session)
    first, second = applications(db_session)
    assert (own.application_id, folded.application_id) == (first.id, second.id)
    assert {a.next_action for a in (first, second)} == {NextAction.FINISH_APPLICATION}
    assert wrong.application_id is None
    assert waiting(db_session) == [wrong]
    file_unfinished(db_session)  # safe to run again
    assert len(applications(db_session)) == 2


def test_filing_leaves_dismissed_emails_alone(db_session: Session) -> None:
    merged(db_session)
    email = stuck(db_session, DATABASE, 10000002)
    dismiss_review(db_session, email.user_id, email.id)
    file_unfinished(db_session)
    assert len(applications(db_session)) == 1


def test_filing_can_be_limited_to_one_account(db_session: Session) -> None:
    merged(db_session)
    email = stuck(db_session, DATABASE, 10000002)
    assert file_unfinished(db_session, user_id=email.user_id + 1).lines == []
    assert email.application_id is None
    (line,) = file_unfinished(db_session, user_id=email.user_id).lines
    assert f"job 10000002: on application {email.application_id}" in line


@pytest.mark.parametrize(
    ("after", "step"),
    [
        (timedelta(days=2), NextAction.WAITING),  # the user finished it
        (timedelta(minutes=5), NextAction.FINISH_APPLICATION),  # the receipt for the form
    ],
)
def test_filing_keeps_a_later_confirmation(
    db_session: Session, after: timedelta, step: NextAction
) -> None:
    receive(db_session, TRACK, GENERAL, 10000001, START)
    stuck(db_session, GENERAL, 10000001)
    receive(db_session, TRACK, GENERAL, 10000001, LATER + after)
    file_unfinished(db_session)
    (application,) = applications(db_session)
    assert application.next_action == step
    assert waiting(db_session) == []


def test_filing_ignores_a_later_confirmation_of_another_job(db_session: Session) -> None:
    application, other = merged(db_session)
    other.received_at = LATER + timedelta(days=2)
    stuck(db_session, GENERAL, 10000001)
    file_unfinished(db_session)
    assert application.next_action == NextAction.FINISH_APPLICATION


@pytest.mark.parametrize(
    ("own_request", "step"),
    [(False, NextAction.WAITING), (True, NextAction.FINISH_APPLICATION)],
)
def test_filing_drops_the_step_another_job_left(
    db_session: Session, own_request: bool, step: NextAction
) -> None:
    receive(db_session, TRACK, GENERAL, 10000001, START)
    (application,) = applications(db_session)
    wrong = stuck(db_session, "Software Engineer, Compiler", 10000004, application)
    if own_request:
        stuck(db_session, GENERAL, 10000001, application)
    application.next_action = NextAction.FINISH_APPLICATION
    db_session.commit()
    file_unfinished(db_session)
    assert wrong.application_id is None
    assert application.next_action == step

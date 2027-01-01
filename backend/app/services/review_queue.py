"""The email review queue: where "the AI asks before it acts" (4.5).

An email lands in the queue when the pipeline could not act on it alone:
    - it is unmatched (no application_id), or
    - it is matched but the classifier was unsure (confidence below the threshold, or no
      confidence at all yet: NULL must count as unsure, because `NULL < 0.8` is NULL in SQL
      and would silently drop the row), or
    - it is matched and confident, its label implies a status, but no status event is linked
      to it: the sync tried and the transition was refused, so the user should decide.
Once the user applies or dismisses it, `reviewed_at` is set and it leaves the queue for good.
An email whose status change the user undid never comes back either, even when a higher threshold
would make it unsure. Its `reviewed_at` stays empty: that also vouches for the sender
(email_applications.known_sender), and an undo says the opposite.

Even then, an email does not need the user when it is settled (see is_settled):
    - the AI is sure it is not about an application (OTHER) and nothing matched it;
    - its label implies the status the application already has (a REJECTION for a
      rejected application): there is nothing to decide;
    - it is history: the application is closed and the email arrived before its last
      status change (an old confirmation for an application rejected since);
    - it says an application isn't finished, and its job number says which one: that is the
      application's next step, on the calendar until it's done.
Without these, a first sync over months of email fills the inbox with hundreds of
"decisions" that are not decisions.

Idempotency: a reviewed email is closed. Applying or dismissing it again raises
AlreadyReviewedError (409) and changes nothing. We chose 409 over "return the current state"
because a second request may differ from the first (double-click on a different status), and
quietly answering 200 would hide that the second choice was ignored. A double-click on the
same button just gets a harmless 409 the frontend can ignore.

Concurrency: the email row is read with SELECT ... FOR UPDATE, so two simultaneous applies on
the same email run one after the other. The second one then sees `reviewed_at` and gets 409,
instead of both passing the check and writing two status events.
"""

from datetime import UTC, date, datetime

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session, selectinload

from app.config import settings
from app.integrations.classifier import status_for_classification
from app.models import (
    Application,
    ApplicationStatus,
    Email,
    EmailClassification,
    EventSource,
    StatusEvent,
)
from app.services.calendar import add_dates
from app.services.email_applications import (
    add_application,
    is_unfinished,
    known_sender,
    note_done,
)
from app.services.job_numbers import job_number, own_numbers
from app.services.postings import save_posting
from app.services.status_rules import change_status, set_finished
from app.services.user_settings import effective_threshold

# Labels that imply a status change (OA_INVITE, INTERVIEW_INVITE, REJECTION, OFFER), taken
# from the classifier's own mapping so the two can't drift apart.
STATUS_LABELS = [c for c in EmailClassification if status_for_classification(c) is not None]

# Statuses that end an application. An email older than the move into one of these is history.
CLOSED_STATUSES = frozenset(
    {ApplicationStatus.REJECTED, ApplicationStatus.WITHDRAWN, ApplicationStatus.ACCEPTED}
)


def is_settled(email: Email, threshold: float) -> bool:
    """True if this email needs no decision even though the queue's SQL picked it.

    Reads email.application and its status_events, so load them up front for many emails.
    """
    sure = email.confidence is not None and email.confidence >= threshold
    application = email.application
    if application is None:
        return sure and email.classification == EmailClassification.OTHER

    implied = status_for_classification(email.classification) if email.classification else None
    if implied is not None and implied == application.status:
        return True
    if implied is None and _is_noted_as_unfinished(email, application):
        return True

    return is_history(email, application)


def _is_noted_as_unfinished(email: Email, application: Application) -> bool:
    """The email says this application isn't finished, and there is no doubt that it means this
    one: "finish it" is its next step already (email_applications.note_finishing)."""
    return (
        is_unfinished(email)
        and job_number(email) in own_numbers(application)
        and known_sender(email, application)
    )


def is_history(email: Email, application: Application) -> bool:
    """The application is closed and the email arrived before its last status change.

    Such an email is a record of the past: it is linked, never asked about, and never
    changes the status (the sync checks this too: REJECTED -> OA is an allowed late reply,
    so without the check an old OA email would reopen a rejected application today).
    """
    changes = application.standing_events
    if application.status not in CLOSED_STATUSES or not changes:
        return False
    return email.received_at < max(event.occurred_at for event in changes)


class EmailNotFoundError(Exception):
    def __init__(self, email_id: int) -> None:
        super().__init__(f"Email with id '{email_id}' not found.")


class ApplicationNotFoundError(Exception):
    def __init__(self, application_id: int) -> None:
        super().__init__(f"Application with id '{application_id}' not found.")


class AlreadyReviewedError(Exception):
    def __init__(self, email_id: int) -> None:
        super().__init__(f"Email with id '{email_id}' was already reviewed.")


class NoApplicationError(Exception):
    def __init__(self, email_id: int) -> None:
        super().__init__(
            f"Email with id '{email_id}' is not matched to an application; send application_id."
        )


def list_review_queue(db: Session, user_id: int, threshold: float | None = None) -> list[Email]:
    """Unreviewed emails that are unmatched or below the confidence threshold, newest first,
    minus the settled ones (is_settled). The threshold defaults to the user's own."""
    if threshold is None:
        threshold = effective_threshold(db, settings, user_id)
    stmt = (
        select(Email)
        .where(
            Email.user_id == user_id,
            Email.reviewed_at.is_(None),
            # The user undid what this email did: that was their decision about it.
            ~select(StatusEvent.id)
            .where(StatusEvent.email_id == Email.id, ~StatusEvent.stands())
            .exists(),
            or_(
                Email.application_id.is_(None),
                Email.confidence.is_(None),
                Email.confidence < threshold,
                # Confident and matched, but the sync wrote no event: the transition was
                # refused (e.g. OFFER -> OFFER, or a REJECTION on an ACCEPTED application).
                # The email still claims something the status doesn't show, so ask.
                and_(
                    Email.classification.in_(STATUS_LABELS),
                    ~select(StatusEvent.id).where(StatusEvent.email_id == Email.id).exists(),
                ),
            ),
        )
        # id breaks ties so two emails with the same received_at keep a stable order.
        .order_by(Email.received_at.desc(), Email.id.desc())
        # is_settled reads each email's application and its events: two queries in all,
        # instead of two per email.
        .options(selectinload(Email.application).selectinload(Application.status_events))
    )
    return [email for email in db.scalars(stmt) if not is_settled(email, threshold)]


def get_email(db: Session, user_id: int, email_id: int) -> Email:
    """The user's email, or EmailNotFoundError (also when it's someone else's)."""
    email = db.get(Email, email_id)
    if email is None or email.user_id != user_id:
        raise EmailNotFoundError(email_id)
    return email


def _get_open_email(db: Session, user_id: int, email_id: int) -> Email:
    """Load and lock the user's email; raise if it isn't theirs, doesn't exist, or was
    already reviewed. Another user's email is reported as not found (see ownership)."""
    email = db.get(Email, email_id, with_for_update=True)
    if email is None or email.user_id != user_id:
        raise EmailNotFoundError(email_id)
    if email.reviewed_at is not None:
        raise AlreadyReviewedError(email_id)
    return email


def apply_review(
    db: Session,
    user_id: int,
    email_id: int,
    application_id: int | None = None,
    to_status: ApplicationStatus | None = None,
    finished: bool | None = None,
) -> Email:
    """Confirm what an email means: link it to an application and optionally change status.

    `application_id` defaults to the email's current match, so a matched email only needs
    `to_status`. Passing a different id re-links the email (the user corrects a wrong match).
    With `to_status`, the change goes through `change_status` (source EMAIL) and the event is
    linked to this email. Everything is saved in one commit, or nothing is: an invalid
    transition raises InvalidTransitionError before anything is written.
    `finished` answers an email that says the application isn't finished; None = not said.
    """
    email = _get_open_email(db, user_id, email_id)

    target_id = application_id if application_id is not None else email.application_id
    if target_id is None:
        raise NoApplicationError(email_id)
    application = db.get(Application, target_id)
    if application is None or application.user_id != user_id:
        raise ApplicationNotFoundError(target_id)

    if to_status is not None:
        # Raises InvalidTransitionError before touching anything, so a bad status leaves
        # the email in the queue unchanged.
        # The email's time, not the click's: the company replied when the email arrived.
        event = change_status(
            db, application, to_status, source=EventSource.EMAIL, occurred_at=email.received_at
        )
        event.email_id = email.id
    if finished is not None:
        set_finished(application, finished)
    if to_status is None:
        note_done(db, email, application)  # the user vouches for the sender by linking it

    email.application = application
    add_dates(db, email, to_status)
    email.reviewed_at = datetime.now(UTC)
    db.commit()
    db.refresh(email)
    return email


def add_from_review(
    db: Session,
    user_id: int,
    email_id: int,
    *,
    company: str,
    position: str,
    location: str | None = None,
    applied_at: date | None = None,
    finished: bool | None = None,
) -> Email:
    """Add the application this email is about, then move it to the status the email implies.

    Unless the user still has to finish it: then that is the next step, whatever the AI read.
    """
    email = _get_open_email(db, user_id, email_id)
    application = add_application(
        db,
        email,
        company_name=company,
        position=position,
        location=location or None,
        applied_at=applied_at,
    )
    save_posting(application, datetime.now(UTC))
    implied = status_for_classification(email.classification) if email.classification else None
    if finished is False:
        set_finished(application, False)
    elif implied is not None:
        event = change_status(
            db, application, implied, source=EventSource.EMAIL, occurred_at=email.received_at
        )
        event.email_id = email.id
    add_dates(db, email)
    email.reviewed_at = datetime.now(UTC)
    db.commit()
    db.refresh(email)
    return email


def dismiss_review(db: Session, user_id: int, email_id: int) -> Email:
    """Take the email out of the queue without changing anything else."""
    email = _get_open_email(db, user_id, email_id)
    email.reviewed_at = datetime.now(UTC)
    db.commit()
    db.refresh(email)
    return email

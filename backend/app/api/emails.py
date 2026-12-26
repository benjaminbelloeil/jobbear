import hmac
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response, status

from app.api.deps import CurrentUser, DbSession, require_email_access
from app.config import settings
from app.integrations.classifier import ClassifierConfigError
from app.jobs.scheduler import SyncAlreadyRunningError, run_email_sync, sort_soon
from app.schemas.email import (
    EmailActivity,
    EmailBodyRead,
    EmailRead,
    EmailSyncResult,
    InboundEmail,
    InboundEmailResult,
    ReviewAddRequest,
    ReviewApplyRequest,
    ReviewEmailRead,
)
from app.services.email_activity import email_activity
from app.services.email_applications import is_unfinished
from app.services.email_intake import store_inbound_email
from app.services.email_links import finish_link
from app.services.forwarding import (
    UnknownRecipientError,
    parse_gmail_confirmation,
    record_confirmation,
    resolve_recipient,
)
from app.services.magic_link import get_owner
from app.services.review_queue import (
    AlreadyReviewedError,
    ApplicationNotFoundError,
    EmailNotFoundError,
    NoApplicationError,
    add_from_review,
    apply_review,
    dismiss_review,
    get_email,
    list_review_queue,
)
from app.services.same_application import application_by_link
from app.services.status_rules import InvalidTransitionError

router = APIRouter(prefix="/emails", tags=["emails"])

# The email receiver is a machine with a shared secret, not a logged-in user, so its one
# route lives on a separate router that `main.py` mounts without the JWT check. Every
# other email route goes on `router` above and is protected.
inbound_router = APIRouter(prefix="/emails", tags=["emails"])


def require_inbound_secret(
    x_inbound_secret: Annotated[str | None, Header()] = None,
) -> None:
    """Let the call through only if `X-Inbound-Secret` matches the configured secret.

    The receiver is a machine, so the user's JWT doesn't apply. An empty setting rejects
    everything (otherwise an empty header would match it). `hmac.compare_digest` takes the
    same time whatever the input, so the answer time leaks nothing about the secret.
    """
    expected = settings.inbound_email_secret
    if (
        not expected
        or x_inbound_secret is None
        or not hmac.compare_digest(x_inbound_secret.encode(), expected.encode())
    ):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid secret.")


@inbound_router.post(
    "/inbound",
    response_model=InboundEmailResult,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_inbound_secret)],
    responses={
        200: {
            "description": "Nothing new stored: a duplicate Message-ID, or Gmail's forwarding "
            "confirmation (kept for the setup page instead)."
        },
        404: {"description": "The recipient address belongs to no account; the email is refused."},
    },
)
def receive_inbound_email(
    payload: InboundEmail, db: DbSession, response: Response
) -> InboundEmailResult:
    """Store one forwarded email. 201 when new; 200 `{stored: false}` for a duplicate.

    A duplicate counts as success so the receiver stops retrying. The account comes from the
    address the email was delivered to (`recipient`), see services/forwarding.py.
    """
    try:
        user = resolve_recipient(db, settings, payload.recipient, lambda: get_owner(db, settings))
    except UnknownRecipientError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e)) from e

    confirmation = parse_gmail_confirmation(
        payload.sender, payload.subject, payload.text or payload.html
    )
    if confirmation is not None:
        record_confirmation(db, user, confirmation, datetime.now(UTC))
        response.status_code = status.HTTP_200_OK
        return InboundEmailResult(stored=False)

    email = store_inbound_email(db, payload, user.id)
    if email is None:
        response.status_code = status.HTTP_200_OK
        return InboundEmailResult(stored=False)
    sort_soon()
    return InboundEmailResult(stored=True, id=email.id)


@router.post(
    "/sync",
    response_model=EmailSyncResult,
    dependencies=[Depends(require_email_access)],
    responses={
        402: {"description": "No trial or pass: email is off for this account."},
        409: {"description": "A sync is already running; nothing was done. Try again later."},
        503: {"description": "The classifier isn't configured (e.g. missing API key)."},
    },
)
def sync_emails_now(user: CurrentUser) -> EmailSyncResult:
    """Sync your own email now: the Inbox page's "Sync now" button.

    Only the signed-in account's emails are processed and counted; the scheduled job covers
    everyone's.

    Calls `jobs.scheduler.run_email_sync`, the same function the scheduled job runs, so
    the two can never drift apart. That function holds a lock for the whole pass: if the
    scheduler (or an earlier click) is already syncing, this answers 409 at once instead
    of waiting or running a second copy. See its docstring for the lock and its limit.

    No `db` parameter of its own: the sync opens and closes its own session (the scheduler has no
    request to borrow one from), so a request session here would sit unused.

    A plain `def` (not `async def`): FastAPI runs it in a worker thread, so a long sync
    doesn't block the event loop and other requests keep being served.
    """
    try:
        return run_email_sync(user=user)
    except SyncAlreadyRunningError as e:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Sync already running."
        ) from e
    except ClassifierConfigError as e:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(e)) from e


@router.get("/activity", response_model=EmailActivity)
def activity(
    db: DbSession, user: CurrentUser, days: Annotated[int, Query(ge=7, le=90)] = 30
) -> EmailActivity:
    """What happened to your email over the last `days` days, for the Settings graphs."""
    return email_activity(db, user.id, days, datetime.now(UTC))


@router.get("/review", response_model=list[ReviewEmailRead])
def review_queue(db: DbSession, user: CurrentUser) -> list[ReviewEmailRead]:
    """Emails waiting for the user: unreviewed and either unmatched or below the confidence
    threshold, newest first. Replaces the old `/emails/unmatched`, which missed matched
    emails the classifier was unsure about."""
    waiting = []
    for email in list_review_queue(db, user.id):
        # Asked again on every load: the application may have been added after the email was read.
        suggested = (
            application_by_link(db, email, email.position_guess)
            if email.application_id is None
            else None
        )
        waiting.append(
            ReviewEmailRead.model_validate(email).model_copy(
                update={
                    "unfinished": is_unfinished(email),
                    "finish_url": finish_link(email),
                    "suggested_application_id": suggested.id if suggested else None,
                }
            )
        )
    return waiting


@router.get(
    "/{email_id}/body",
    response_model=EmailBodyRead,
    responses={404: {"description": "Email not found."}},
)
def email_body(email_id: int, db: DbSession, user: CurrentUser) -> EmailBodyRead:
    """The whole email, for the Inbox's "Read the whole email". Apart from the queue, which
    is polled and would carry every body each time."""
    try:
        return EmailBodyRead.model_validate(get_email(db, user.id, email_id))
    except EmailNotFoundError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e)) from e


@router.post(
    "/{email_id}/apply",
    response_model=EmailRead,
    responses={
        404: {"description": "Email or application not found."},
        409: {"description": "Email already reviewed; nothing changed."},
        422: {"description": "No application to link, or the status change is not allowed."},
    },
)
def apply_email(
    email_id: int, payload: ReviewApplyRequest, db: DbSession, user: CurrentUser
) -> EmailRead:
    """Confirm an email: link it to an application and, with `to_status`, change the status.

    The status change is logged as an EMAIL event linked to this email. Already reviewed
    emails get 409 (see `services.review_queue` for why).
    """
    try:
        email = apply_review(
            db,
            user.id,
            email_id,
            payload.application_id,
            payload.to_status,
            finished=payload.finished,
        )
    except (EmailNotFoundError, ApplicationNotFoundError) as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e)) from e
    except AlreadyReviewedError as e:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(e)) from e
    except (NoApplicationError, InvalidTransitionError) as e:
        # 422 like POST /applications/{id}/status, so the frontend handles both the same way.
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(e)) from e
    return EmailRead.model_validate(email)


@router.post(
    "/{email_id}/application",
    response_model=EmailRead,
    status_code=status.HTTP_201_CREATED,
    responses={
        404: {"description": "Email not found."},
        409: {"description": "Email already reviewed; nothing changed."},
    },
)
def add_application_from_email(
    email_id: int, payload: ReviewAddRequest, db: DbSession, user: CurrentUser
) -> EmailRead:
    """Add the application an email is about: the Inbox's "Add application" button.

    The company is created if it's new, and the application moves to the status the email
    implies (an interview invite puts it in INTERVIEWING).
    """
    try:
        email = add_from_review(db, user.id, email_id, **payload.model_dump())
    except EmailNotFoundError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e)) from e
    except AlreadyReviewedError as e:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(e)) from e
    return EmailRead.model_validate(email)


@router.post(
    "/{email_id}/dismiss",
    response_model=EmailRead,
    responses={
        404: {"description": "Email not found."},
        409: {"description": "Email already reviewed; nothing changed."},
    },
)
def dismiss_email(email_id: int, db: DbSession, user: CurrentUser) -> EmailRead:
    """Take an email out of the review queue. Sets `reviewed_at` and changes nothing else."""
    try:
        email = dismiss_review(db, user.id, email_id)
    except EmailNotFoundError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e)) from e
    except AlreadyReviewedError as e:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(e)) from e
    return EmailRead.model_validate(email)

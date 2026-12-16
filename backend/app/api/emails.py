import hmac
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Response, status

from app.api.deps import DbSession
from app.config import settings
from app.schemas.email import (
    EmailRead,
    EmailSyncResult,
    InboundEmail,
    InboundEmailResult,
    ReviewApplyRequest,
)
from app.services.email_intake import store_inbound_email
from app.services.review_queue import (
    AlreadyReviewedError,
    ApplicationNotFoundError,
    EmailNotFoundError,
    NoApplicationError,
    apply_review,
    dismiss_review,
    list_review_queue,
)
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
    responses={200: {"description": "Already stored (duplicate Message-ID); nothing changed."}},
)
def receive_inbound_email(
    payload: InboundEmail, db: DbSession, response: Response
) -> InboundEmailResult:
    """Store one forwarded email. 201 when new; 200 `{stored: false}` for a duplicate.

    A duplicate counts as success so the receiver stops retrying.
    """
    email = store_inbound_email(db, payload)
    if email is None:
        response.status_code = status.HTTP_200_OK
        return InboundEmailResult(stored=False)
    return InboundEmailResult(stored=True, id=email.id)


@router.post("/sync", response_model=EmailSyncResult)
def sync_emails(db: DbSession) -> EmailSyncResult:
    """Run an email sync now (same code path as the scheduled job)."""
    # TODO(me): call the same function the scheduler uses (jobs.scheduler.run_email_sync).
    #           Think about what happens if this runs while the scheduled sync is running.
    raise NotImplementedError


@router.get("/review", response_model=list[EmailRead])
def review_queue(db: DbSession) -> list[EmailRead]:
    """Emails waiting for the user: unreviewed and either unmatched or below the confidence
    threshold, newest first. Replaces the old `/emails/unmatched`, which missed matched
    emails the classifier was unsure about."""
    return [EmailRead.model_validate(email) for email in list_review_queue(db)]


@router.post(
    "/{email_id}/apply",
    response_model=EmailRead,
    responses={
        404: {"description": "Email or application not found."},
        409: {"description": "Email already reviewed; nothing changed."},
        422: {"description": "No application to link, or the status change is not allowed."},
    },
)
def apply_email(email_id: int, payload: ReviewApplyRequest, db: DbSession) -> EmailRead:
    """Confirm an email: link it to an application and, with `to_status`, change the status.

    The status change is logged as an EMAIL event linked to this email. Already reviewed
    emails get 409 (see `services.review_queue` for why).
    """
    try:
        email = apply_review(db, email_id, payload.application_id, payload.to_status)
    except (EmailNotFoundError, ApplicationNotFoundError) as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e)) from e
    except AlreadyReviewedError as e:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(e)) from e
    except (NoApplicationError, InvalidTransitionError) as e:
        # 422 like POST /applications/{id}/status, so the frontend handles both the same way.
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(e)) from e
    return EmailRead.model_validate(email)


@router.post(
    "/{email_id}/dismiss",
    response_model=EmailRead,
    responses={
        404: {"description": "Email not found."},
        409: {"description": "Email already reviewed; nothing changed."},
    },
)
def dismiss_email(email_id: int, db: DbSession) -> EmailRead:
    """Take an email out of the review queue. Sets `reviewed_at` and changes nothing else."""
    try:
        email = dismiss_review(db, email_id)
    except EmailNotFoundError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e)) from e
    except AlreadyReviewedError as e:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(e)) from e
    return EmailRead.model_validate(email)

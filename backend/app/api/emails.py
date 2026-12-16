import hmac
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Response, status

from app.api.deps import DbSession
from app.config import settings
from app.schemas.email import EmailRead, EmailSyncResult, InboundEmail, InboundEmailResult
from app.services.email_intake import store_inbound_email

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


@router.get("/unmatched", response_model=list[EmailRead])
def unmatched_emails(db: DbSession) -> list[EmailRead]:
    """Emails with no application_id, newest first, for manual review."""
    # TODO(me): query emails where application_id is null.
    raise NotImplementedError

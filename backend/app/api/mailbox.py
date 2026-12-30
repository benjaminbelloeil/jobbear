"""Send email from the user's own Gmail. Logic lives in services/mailbox.py."""

from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Annotated, Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, status

from app.api.deps import SENDING_NEEDS_A_PASS, CurrentUser, DbSession, require_sending_access
from app.config import settings
from app.integrations.gmail_send import AccessLostError, MailboxError, MissingPermissionError
from app.models import Application, SendState
from app.schemas.mailbox import (
    ConnectFinish,
    ConnectStart,
    DueFollowUp,
    MailboxRead,
    SendEmailRequest,
    SendEmailResult,
)
from app.services import mailbox
from app.services.ownership import get_owned

router = APIRouter(tags=["mailbox"])

# Connecting and sending are part of a pass (services.mailbox.send checks its own, after looking
# for an earlier answer). Seeing the drafts and disconnecting are free.
NEEDS_A_PASS = [Depends(require_sending_access)]
NO_PASS: dict[int | str, dict[str, Any]] = {
    402: {"description": "No trial or pass: sending is off for this account."}
}


def google_client() -> Iterator[httpx.Client]:
    with httpx.Client() as client:
        yield client


Google = Annotated[httpx.Client, Depends(google_client)]


def _require_available() -> None:
    if not mailbox.available(settings):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not available here.")


@router.get("/mailbox", response_model=MailboxRead)
def read_mailbox(db: DbSession, user: CurrentUser) -> MailboxRead:
    """Whether you can send from here, and from which address."""
    if not mailbox.available(settings):
        return MailboxRead(available=False, email=None)
    row = mailbox.connection(db, user.id)
    return MailboxRead(available=True, email=row.email if row else None)


@router.post(
    "/mailbox/connect/start",
    response_model=ConnectStart,
    dependencies=NEEDS_A_PASS,
    responses=NO_PASS,
)
def connect_start(user: CurrentUser) -> ConnectStart:
    """Where to send the browser to connect Gmail."""
    _require_available()
    begun = mailbox.start(settings, user, datetime.now(UTC))
    return ConnectStart(url=begun.url, flow=begun.flow)


# What the /auth/gmail page shows for each refusal (frontend/src/pages/ConnectGmail.tsx).
CONNECT_REFUSALS: tuple[tuple[type[Exception], int, str], ...] = (
    (mailbox.InvalidFlowError, status.HTTP_400_BAD_REQUEST, "expired"),
    (MissingPermissionError, status.HTTP_403_FORBIDDEN, "permission"),
    (MailboxError, status.HTTP_502_BAD_GATEWAY, "google"),
)


@router.post(
    "/mailbox/connect/finish",
    response_model=MailboxRead,
    dependencies=NEEDS_A_PASS,
    responses=NO_PASS,
)
def connect_finish(
    payload: ConnectFinish, db: DbSession, user: CurrentUser, client: Google
) -> MailboxRead:
    """Keep what Google sent back, encrypted."""
    _require_available()
    try:
        row = mailbox.finish(
            db,
            settings,
            user,
            code=payload.code,
            state=payload.state,
            flow=payload.flow,
            client=client,
        )
    except (mailbox.InvalidFlowError, MailboxError) as e:
        code, reason = next((c, r) for kind, c, r in CONNECT_REFUSALS if isinstance(e, kind))
        raise HTTPException(code, reason) from e
    return MailboxRead(available=True, email=row.email)


@router.delete("/mailbox", status_code=status.HTTP_204_NO_CONTENT)
def disconnect(db: DbSession, user: CurrentUser, client: Google) -> None:
    """Forget your Gmail account and give the permission back to Google."""
    mailbox.disconnect(db, settings, user.id, client)


@router.get("/follow-ups", response_model=list[DueFollowUp])
def due_follow_ups(db: DbSession, user: CurrentUser) -> list[DueFollowUp]:
    """The follow-ups that are due, with who to write to."""
    return mailbox.due_follow_ups(db, user.id, datetime.now(UTC))


@router.post(
    "/applications/{application_id}/send-email",
    response_model=SendEmailResult,
    response_model_exclude_none=True,
    responses={
        **NO_PASS,
        409: {
            "description": "No mailbox connected (not_connected), no longer due (not_due), or an "
            "earlier email to ask about first: reason (still_sending, maybe_sent, already_sent) "
            "and email_id."
        },
        429: {"description": "Too many emails in the last 24 hours."},
        502: {"description": "Google refused or couldn't be reached (not_sent)."},
    },
)
def send_email(
    application_id: int,
    payload: SendEmailRequest,
    db: DbSession,
    user: CurrentUser,
    client: Google,
) -> SendEmailResult:
    """Send an email you confirmed, from your own Gmail. The same request_key sends once."""
    _require_available()
    application = get_owned(db, Application, application_id, user.id)
    if application is None:
        raise HTTPException(404, f"Application with id '{application_id}' not found.")
    try:
        row = mailbox.send(db, settings, user, application, payload, datetime.now(UTC), client)
    except mailbox.NeedsPassError as e:
        raise HTTPException(status.HTTP_402_PAYMENT_REQUIRED, SENDING_NEEDS_A_PASS) from e
    except (mailbox.NotConnectedError, AccessLostError) as e:
        raise HTTPException(status.HTTP_409_CONFLICT, "not_connected") from e
    except mailbox.NotDueError as e:
        raise HTTPException(status.HTTP_409_CONFLICT, "not_due") from e
    except mailbox.AskFirstError as e:
        raise HTTPException(
            status.HTTP_409_CONFLICT, {"reason": e.reason, "email_id": e.email_id}
        ) from e
    except mailbox.ApplicationGoneError as e:
        raise HTTPException(404, "That application doesn't exist anymore.") from e
    except mailbox.ResumeNotFoundError as e:
        raise HTTPException(404, "That resume doesn't exist anymore.") from e
    except mailbox.DailyLimitError as e:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            f"You can send {mailbox.MAX_PER_DAY} emails a day from here. Try again tomorrow.",
        ) from e
    except MailboxError as e:
        raise HTTPException(
            # The page knows this one from a server that broke halfway, where nobody can tell.
            status.HTTP_502_BAD_GATEWAY,
            "not_sent",
        ) from e
    if row.state == SendState.SENT and row.fingerprint != mailbox.fingerprint(payload):
        return SendEmailResult(state="EARLIER_SENT")
    return SendEmailResult(
        state=row.state, email_id=row.id if row.state == SendState.UNKNOWN else None
    )

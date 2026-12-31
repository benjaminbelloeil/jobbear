"""Send email from the user's own mailbox. Logic lives in services/mailbox.py."""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import SENDING_NEEDS_A_PASS, CurrentUser, DbSession, require_sending_access
from app.config import settings
from app.integrations.mail_sending import (
    AccessLostError,
    AttachmentTooLargeError,
    MailboxError,
    MissingPermissionError,
    WrongPasswordError,
)
from app.models import Application, MailProvider, SendState
from app.schemas.mailbox import (
    ConnectedMailbox,
    ConnectFinish,
    ConnectPassword,
    ConnectStart,
    ConnectWith,
    DueFollowUp,
    MailboxRead,
    SendEmailRequest,
    SendEmailResult,
    SentEmailRead,
)
from app.services import mailbox, replies
from app.services.contact import UndeliverableError
from app.services.ownership import get_owned
from app.services.rate_limit import RateLimiter

router = APIRouter(tags=["mailbox"])

# Connecting and sending are part of a pass (services.mailbox.send checks its own, after looking
# for an earlier answer). Seeing the drafts and disconnecting are free.
NEEDS_A_PASS = [Depends(require_sending_access)]
NO_PASS: dict[int | str, dict[str, Any]] = {
    402: {"description": "No trial or pass: sending is off for this account."}
}


# Enough for typing mistakes, too few to guess somebody's password through us.
PASSWORD_TRIES_PER_HOUR = 10
_password_tries = RateLimiter(timedelta(hours=1))


def google_client() -> Iterator[httpx.Client]:
    with httpx.Client() as client:
        yield client


Google = Annotated[httpx.Client, Depends(google_client)]


def _require(provider: MailProvider | None = None) -> None:
    """This provider, or any if none is named."""
    can = mailbox.providers(settings)
    if not can or (provider is not None and provider not in can):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not available here.")


def _read(db: Session, user_id: int) -> MailboxRead:
    return MailboxRead(
        providers=mailbox.providers(settings),
        mailboxes=[
            ConnectedMailbox.model_validate(row)
            for row in mailbox.connections(db, settings, user_id)
        ],
    )


@router.get("/mailbox", response_model=MailboxRead)
def read_mailbox(db: DbSession, user: CurrentUser) -> MailboxRead:
    """Whether you can send from here, and from which mailboxes."""
    return _read(db, user.id)


@router.post(
    "/mailbox/connect/start",
    response_model=ConnectStart,
    dependencies=NEEDS_A_PASS,
    responses=NO_PASS,
)
def connect_start(user: CurrentUser, payload: ConnectWith | None = None) -> ConnectStart:
    """Where to send the browser to connect Gmail or Outlook."""
    provider = (payload or ConnectWith()).provider
    _require(provider)
    begun = mailbox.start(settings, user, provider, datetime.now(UTC))
    return ConnectStart(url=begun.url, flow=begun.flow)


# What the page shows for each refusal (frontend/src/pages/ConnectMailbox.tsx).
CONNECT_REFUSALS: tuple[tuple[type[Exception], int, str], ...] = (
    (mailbox.InvalidFlowError, status.HTTP_400_BAD_REQUEST, "expired"),
    (MissingPermissionError, status.HTTP_403_FORBIDDEN, "permission"),
    (MailboxError, status.HTTP_502_BAD_GATEWAY, "provider"),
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
    """Keep what Google or Microsoft sent back, encrypted."""
    _require()
    try:
        mailbox.finish(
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
    return _read(db, user.id)


@router.post(
    "/mailbox/connect/password",
    response_model=MailboxRead,
    dependencies=NEEDS_A_PASS,
    responses={
        **NO_PASS,
        400: {"description": "The provider didn't accept the password (wrong_password)."},
        429: {"description": "Too many tries in the last hour."},
        502: {"description": "The mail server couldn't be reached (provider)."},
    },
)
def connect_password(payload: ConnectPassword, db: DbSession, user: CurrentUser) -> MailboxRead:
    """Connect iCloud or Yahoo with an app password, kept encrypted."""
    _require(payload.provider)
    if not _password_tries.allow(str(user.id), PASSWORD_TRIES_PER_HOUR, datetime.now(UTC)):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS, "Too many tries. Wait an hour, then try again."
        )
    try:
        mailbox.connect_with_password(
            db,
            settings,
            user,
            provider=payload.provider,
            email=payload.email,
            password=payload.password.get_secret_value(),
        )
    except WrongPasswordError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "wrong_password") from e
    except MailboxError as e:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "provider") from e
    return _read(db, user.id)


@router.delete("/mailbox/{mailbox_id}", status_code=status.HTTP_204_NO_CONTENT)
def disconnect(mailbox_id: int, db: DbSession, user: CurrentUser, client: Google) -> None:
    """Forget one of your mailboxes. With Gmail, also give the permission back to Google."""
    mailbox.disconnect(db, settings, user.id, mailbox_id, client)


@router.get("/follow-ups", response_model=list[DueFollowUp])
def due_follow_ups(db: DbSession, user: CurrentUser) -> list[DueFollowUp]:
    """The follow-ups that are due, with who to write to."""
    return mailbox.due_follow_ups(db, user.id, datetime.now(UTC))


@router.get("/sent-emails", response_model=list[SentEmailRead])
def sent_emails(
    db: DbSession, user: CurrentUser, application_id: int | None = None
) -> list[SentEmailRead]:
    """The emails you sent from here, newest first, and whether each was answered."""
    return replies.sent_emails(db, user.id, application_id)


@router.delete("/sent-emails/{sent_id}", status_code=status.HTTP_204_NO_CONTENT)
def forget_sent_email(sent_id: int, db: DbSession, user: CurrentUser) -> None:
    """Take an email off your list. The one in your own mailbox stays."""
    if not mailbox.forget_sent(db, user.id, sent_id):
        raise HTTPException(404, "That email isn't on your list anymore.")


@router.post(
    "/applications/{application_id}/send-email",
    response_model=SendEmailResult,
    response_model_exclude_none=True,
    responses={
        **NO_PASS,
        409: {
            "description": "The mailbox they confirmed isn't connected (not_connected), "
            "none was named (a sentence for the user), no longer "
            "due (not_due), or an earlier email to ask about first: reason "
            "(still_sending, maybe_sent, already_sent) and email_id."
        },
        413: {"description": "The resume is too big for this provider."},
        422: {"description": "Not a valid email, or its domain takes none."},
        429: {"description": "Too many emails in the last 24 hours."},
        502: {"description": "The provider refused or couldn't be reached (not_sent)."},
    },
)
def send_email(
    application_id: int,
    payload: SendEmailRequest,
    db: DbSession,
    user: CurrentUser,
    client: Google,
) -> SendEmailResult:
    """Send an email you confirmed, from your own mailbox. The same request_key sends once."""
    _require()
    application = get_owned(db, Application, application_id, user.id)
    if application is None:
        raise HTTPException(404, f"Application with id '{application_id}' not found.")
    try:
        row = mailbox.send(db, settings, user, application, payload, datetime.now(UTC), client)
    except mailbox.NeedsPassError as e:
        raise HTTPException(status.HTTP_402_PAYMENT_REQUIRED, SENDING_NEEDS_A_PASS) from e
    except (mailbox.NotConnectedError, AccessLostError) as e:
        raise HTTPException(status.HTTP_409_CONFLICT, "not_connected") from e
    except mailbox.OldPageError as e:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "It wasn’t sent: JobBear was updated. Reload this page, then send it again.",
        ) from e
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
    except UndeliverableError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, e.message) from e
    except mailbox.DailyLimitError as e:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            f"You can send {mailbox.MAX_PER_DAY} emails a day from here. Try again tomorrow.",
        ) from e
    except AttachmentTooLargeError as e:
        raise HTTPException(
            status.HTTP_413_CONTENT_TOO_LARGE,
            "Outlook takes files under 3 MB from JobBear, and this resume is bigger.",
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

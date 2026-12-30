"""The signed-in user's own account. Logic lives in services/account.py."""

from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, status
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse

from app.api.billing import Provider
from app.api.deps import CurrentUser, DbSession
from app.api.mailbox import Google
from app.config import settings
from app.integrations.gmail_send import revoke
from app.models import User
from app.schemas.account import AccountDelete, AccountRead, AccountUpdate
from app.services import mailbox
from app.services.account import (
    ConfirmationMismatchError,
    delete_account,
    export_data,
    update_name,
)
from app.services.billing import PaymentProviderError

router = APIRouter(prefix="/account", tags=["account"])


@router.get("", response_model=AccountRead)
def get_account(user: CurrentUser) -> User:
    """Your email, name and when you joined."""
    return user


@router.patch("", response_model=AccountRead)
def patch_account(payload: AccountUpdate, db: DbSession, user: CurrentUser) -> User:
    """Change your name."""
    return update_name(db, user, payload.name)


@router.get("/export")
def export_account(db: DbSession, user: CurrentUser) -> JSONResponse:
    """Everything JobBear stores about you, as one JSON file."""
    now = datetime.now(UTC)
    return JSONResponse(
        jsonable_encoder(export_data(db, user, now)),
        headers={
            "Content-Disposition": f'attachment; filename="jobbear-{now:%Y-%m-%d}.json"',
            # Personal data: no browser or proxy may keep a copy.
            "Cache-Control": "no-store",
        },
    )


@router.post(
    "/delete",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={
        400: {"description": "The typed email isn't this account's."},
        502: {"description": "Automatic renewal couldn't be stopped, so nothing was deleted."},
    },
)
def delete_my_account(
    payload: AccountDelete,
    db: DbSession,
    user: CurrentUser,
    provider: Provider,
    google: Google,
) -> None:
    """Delete your account and everything in it, for good.

    A POST with a body, not DELETE: the typed email has to travel in the body (never in a
    URL, which ends up in logs), and some proxies drop the body of a DELETE.
    """
    mailbox_key = mailbox.google_key(db, settings, user.id)
    try:
        delete_account(db, user, payload.confirm_email, provider)
    except ConfirmationMismatchError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="That isn't this account's email. Nothing was deleted.",
        ) from e
    except PaymentProviderError as e:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Automatic renewal couldn't be stopped, so nothing was deleted. Try again.",
        ) from e
    if mailbox_key is not None:
        revoke(mailbox_key, google)

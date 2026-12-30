"""Shared FastAPI dependencies."""

from datetime import UTC, datetime
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.models import User
from app.services.auth import decode_access_token
from app.services.billing import has_email_access

DbSession = Annotated[Session, Depends(get_db)]

# Only reads the `Authorization: Bearer ...` header; tokenUrl is just what /docs displays.
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/magic-link/verify")

INVALID_TOKEN = "Could not validate credentials"


def get_current_user(token: Annotated[str, Depends(oauth2_scheme)], db: DbSession) -> User:
    """Validate the bearer JWT and return the account it was issued to.

    401 (with `WWW-Authenticate: Bearer`) if the token is missing, expired, has a bad
    signature, or names an account that no longer exists (deleted since). Every failure
    gives the same body, so the response never says which check failed.

    - `decode_access_token` checks the signature with a fixed allow-list of algorithms, so
      a token can't pick its own (`alg: none`). It also requires `sub` and `exp`.
    - FastAPI caches a dependency per request, so routes that also take `user: CurrentUser`
      don't run this twice.
    """
    try:
        subject = decode_access_token(token)
        user_id = int(subject)
    except (jwt.InvalidTokenError, ValueError):
        raise _credentials_error() from None
    user = db.get(User, user_id)
    if user is None:
        raise _credentials_error()
    return user


def _credentials_error() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=INVALID_TOKEN,
        headers={"WWW-Authenticate": "Bearer"},
    )


CurrentUser = Annotated[User, Depends(get_current_user)]


EMAIL_NEEDS_A_PASS = (
    "Reading your email needs a pass. You can still add and update applications by hand."
)


def require_email_access(user: CurrentUser) -> None:
    """402 without a trial or pass (services.billing): email is what a pass pays for.

    On the routes that make the AI read email. Sending has the same rule below, and
    everything else is free.
    """
    _require_pass(user, EMAIL_NEEDS_A_PASS)


SENDING_NEEDS_A_PASS = (
    "Sending from JobBear needs a pass. You can still open this email in your own mailbox."
)


def require_sending_access(user: CurrentUser) -> None:
    """402 without a trial or pass: sending from the user's Gmail is part of it too."""
    _require_pass(user, SENDING_NEEDS_A_PASS)


def _require_pass(user: User, message: str) -> None:
    if not has_email_access(user, settings, datetime.now(UTC)):
        raise HTTPException(status.HTTP_402_PAYMENT_REQUIRED, message)

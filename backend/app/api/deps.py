"""Shared FastAPI dependencies."""

from datetime import UTC, datetime
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.models import User
from app.services.auth import decode_access_token
from app.services.billing import has_access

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


# Methods that add or change data. GET only reads; DELETE stays open on purpose, so an
# account whose access ended can still remove its data (nobody is held hostage).
WRITE_METHODS = frozenset({"POST", "PUT", "PATCH"})
ACCESS_ENDED = (
    "Your trial or pass has ended. Your data is still here to read; "
    "buy a pass to add or sync again."
)


def require_active_access(request: Request, user: CurrentUser) -> None:
    """402 for writes once the trial or pass has ended (6.8f, services.billing).

    Mounted in main.py on the routers that hold the user's job data, like the JWT check:
    a write route added to one of them is gated without anyone remembering to. Settings
    that aren't job data (preferences, billing itself) are mounted without it.
    """
    if request.method in WRITE_METHODS and not has_access(user, settings, datetime.now(UTC)):
        raise HTTPException(status_code=status.HTTP_402_PAYMENT_REQUIRED, detail=ACCESS_ENDED)

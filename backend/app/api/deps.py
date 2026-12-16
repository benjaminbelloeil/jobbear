"""Shared FastAPI dependencies."""

import hmac
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.services.auth import decode_access_token

DbSession = Annotated[Session, Depends(get_db)]

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login")

INVALID_TOKEN = "Could not validate credentials"


def get_current_user(token: Annotated[str, Depends(oauth2_scheme)]) -> str:
    """Validate the bearer JWT and return the admin email it was issued for.

    Raise 401 (with a `WWW-Authenticate: Bearer` header) if the token is missing,
    expired, has a bad signature, or its subject isn't `settings.admin_email`.

    - A missing or non-Bearer `Authorization` header never reaches this body:
      `oauth2_scheme` already answers 401 with the same header.
    - `decode_access_token` checks the signature against `settings.jwt_secret` with a
      fixed allow-list of algorithms (`[settings.jwt_algorithm]`), so a token cannot pick
      its own algorithm (`alg: none`, or a different HMAC). It also requires `sub` and
      `exp`. Every failure is a subclass of `jwt.InvalidTokenError`.
    - The subject is compared with `hmac.compare_digest`, case-insensitively, the same way
      login compares the email.

    Every failure gives the same 401 body, so the response never says which check failed.

    Docs: https://fastapi.tiangolo.com/tutorial/security/oauth2-jwt/
    """
    try:
        subject = decode_access_token(token)
    except jwt.InvalidTokenError:
        raise _credentials_error() from None

    admin_email = str(settings.admin_email)
    if not hmac.compare_digest(subject.casefold().encode(), admin_email.casefold().encode()):
        raise _credentials_error()
    return admin_email


def _credentials_error() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=INVALID_TOKEN,
        headers={"WWW-Authenticate": "Bearer"},
    )


CurrentUser = Annotated[str, Depends(get_current_user)]

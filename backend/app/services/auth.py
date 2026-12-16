"""Session tokens (JWT). Sign-in itself is by magic link: see services.magic_link.

The token's subject (`sub`) is the user's id as a string. An id, not the email: an email
can change later, and the id is what every row's user_id points at.
"""

from datetime import UTC, datetime, timedelta

import jwt

from app.config import settings


def create_access_token(subject: str, now: datetime | None = None) -> str:
    """Sign a JWT for `subject` that expires `settings.jwt_expire_minutes` from now (UTC)."""
    issued_at = now or datetime.now(UTC)
    claims = {
        "sub": subject,
        "iat": issued_at,
        "exp": issued_at + timedelta(minutes=settings.jwt_expire_minutes),
    }
    return jwt.encode(claims, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> str:
    """Return the token's subject (a user id, as a string).

    Raises `jwt.InvalidTokenError` (or a subclass such as `ExpiredSignatureError`) if the
    signature is wrong, the token expired, or the `sub`/`exp` claims are missing.
    """
    claims = jwt.decode(
        token,
        settings.jwt_secret,
        algorithms=[settings.jwt_algorithm],  # fixed allow-list: never trust the header's alg
        options={"require": ["sub", "exp"]},
    )
    subject = claims["sub"]
    if not isinstance(subject, str):
        raise jwt.InvalidTokenError("sub claim must be a string")
    return subject

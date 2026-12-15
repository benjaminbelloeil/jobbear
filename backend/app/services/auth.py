"""Single-user authentication: check the admin credentials and issue / read JWTs.

v1 has exactly one account, configured in settings (`ADMIN_EMAIL` + `ADMIN_PASSWORD_HASH`).
There is no users table; multi-user accounts are a later milestone.
"""

import hmac
import logging
from datetime import UTC, datetime, timedelta

import jwt
from pwdlib import PasswordHash
from pwdlib.exceptions import UnknownHashError

from app.config import settings

logger = logging.getLogger(__name__)

# Argon2id with pwdlib's recommended parameters. Built once: it holds no per-request state.
password_hash = PasswordHash.recommended()

# A real argon2 hash of a throwaway password. When the configured hash is missing or
# unreadable we still run one verify against this, so a failed login costs the same time
# whatever the reason.
_DUMMY_HASH = password_hash.hash("jobbear-dummy-password-never-matches")


def _password_matches(password: str, stored_hash: str) -> bool:
    """Verify `password` against `stored_hash`; anything unusable counts as a mismatch."""
    if not stored_hash:
        password_hash.verify(password, _DUMMY_HASH)
        return False
    try:
        return password_hash.verify(password, stored_hash)
    except UnknownHashError:
        logger.error("ADMIN_PASSWORD_HASH is not a valid pwdlib hash; every login will fail.")
        password_hash.verify(password, _DUMMY_HASH)
        return False


def authenticate(email: str, password: str) -> bool:
    """Return True only if both the email and the password match the configured admin.

    The password hash is always checked, even when the email is wrong, so the response time
    doesn't reveal whether the email was right. The email comparison is case-insensitive
    and uses `hmac.compare_digest` for a constant-time compare.
    """
    email_ok = hmac.compare_digest(
        email.strip().casefold().encode(), str(settings.admin_email).casefold().encode()
    )
    password_ok = _password_matches(password, settings.admin_password_hash)
    return email_ok and password_ok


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
    """Return the token's subject (the admin email).

    Raises `jwt.InvalidTokenError` (or a subclass such as `ExpiredSignatureError`) if the
    signature is wrong, the token expired, or the `sub`/`exp` claims are missing. 6.2's
    `get_current_user` turns that into a 401.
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

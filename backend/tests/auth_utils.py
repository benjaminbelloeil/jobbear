"""Known auth settings for tests, so no test depends on the real `.env`."""

from datetime import UTC, datetime, timedelta
from typing import Any

import jwt

TEST_ADMIN_EMAIL = "admin@example.com"
# 64+ bytes, so even the HS512 test token is signed with a key PyJWT accepts without warning.
TEST_JWT_SECRET = "test-secret-that-is-long-enough-for-hs256-and-hs512-0123456789abcdef"
TEST_JWT_ALGORITHM = "HS256"


def make_token(
    *,
    sub: str | None = TEST_ADMIN_EMAIL,
    expires_in: timedelta | None = timedelta(minutes=5),
    secret: str = TEST_JWT_SECRET,
    algorithm: str = TEST_JWT_ALGORITHM,
    **extra_claims: Any,
) -> str:
    """Sign a JWT by hand. Pass `sub=None` or `expires_in=None` to leave that claim out."""
    claims: dict[str, Any] = dict(extra_claims)
    if sub is not None:
        claims["sub"] = sub
    if expires_in is not None:
        claims["exp"] = datetime.now(UTC) + expires_in
    return jwt.encode(claims, secret, algorithm=algorithm)

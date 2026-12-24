"""Google's side of "Sign in with Google" (OpenID Connect).

Two calls: build the address of Google's consent page, and swap the one-time code it sends
back for who the person is. What that person may do in JobBear is services/google_signin.py.

Nothing to do with reading Gmail (integrations/gmail.py): this asks only for the name of the
account, never for the mailbox, and keeps no Google token afterwards.
"""

import logging
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode

import httpx
import jwt

from app.config import Settings

logger = logging.getLogger(__name__)

AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
ISSUERS = ["https://accounts.google.com", "accounts.google.com"]
SCOPE = "openid email profile"
TIMEOUT_SECONDS = 10
CLOCK_SKEW_SECONDS = 30


class GoogleSignInError(Exception):
    """Google refused the code, didn't answer, or answered something we can't trust."""


@dataclass(frozen=True)
class GoogleIdentity:
    sub: str  # Google's permanent id for this account; the email can change, this can't
    email: str
    email_verified: bool


def redirect_uri(settings: Settings) -> str:
    """Where Google sends people back. Must match the Google client's setting exactly."""
    return f"{settings.app_url.rstrip('/')}/auth/google"


def authorize_url(settings: Settings, *, state: str, nonce: str, code_challenge: str) -> str:
    return f"{AUTHORIZE_URL}?" + urlencode(
        {
            "client_id": settings.google_signin_client_id,
            "redirect_uri": redirect_uri(settings),
            "response_type": "code",
            "scope": SCOPE,
            "state": state,
            "nonce": nonce,
            "code_challenge": code_challenge,
            "code_challenge_method": "S256",
            # Always show the account list: people often have a personal and a work account.
            "prompt": "select_account",
        }
    )


def fetch_identity(
    settings: Settings,
    *,
    code: str,
    code_verifier: str,
    nonce: str,
    client: httpx.Client | None = None,
) -> GoogleIdentity:
    """Swap the code for the ID token and read it. Raises GoogleSignInError."""
    http = client or httpx.Client()
    try:
        response = http.post(
            TOKEN_URL,
            data={
                "grant_type": "authorization_code",
                "code": code,
                "code_verifier": code_verifier,
                "client_id": settings.google_signin_client_id,
                "client_secret": settings.google_signin_client_secret,
                "redirect_uri": redirect_uri(settings),
            },
            timeout=TIMEOUT_SECONDS,
        )
        answer: Any = response.json()
    except (httpx.HTTPError, ValueError) as e:
        raise GoogleSignInError("Google did not answer.") from e
    finally:
        if client is None:
            http.close()
    if not isinstance(answer, dict):
        raise GoogleSignInError("Google's answer isn't an object.")
    if response.status_code != 200:
        # Google's short error name, e.g. invalid_grant (code used twice) or invalid_client
        # (wrong secret). Never the whole answer: it can hold tokens.
        logger.warning("Google sign-in refused: %s", str(answer.get("error"))[:60])
        raise GoogleSignInError("Google refused the sign-in.")
    return _read_id_token(settings, answer.get("id_token"), nonce)


def _read_id_token(settings: Settings, id_token: Any, nonce: str) -> GoogleIdentity:
    """Check the ID token's claims and return who it names.

    The signature isn't checked, which is only right because the token came straight from
    Google over HTTPS in the call above (OpenID Connect Core, 3.1.3.7, step 6). A token
    that passed through the browser would need its signature checked.
    """
    if not isinstance(id_token, str):
        raise GoogleSignInError("Google sent no ID token.")
    try:
        claims = jwt.decode(
            id_token,
            options={
                "verify_signature": False,
                "verify_aud": True,
                "verify_iss": True,
                "verify_exp": True,
                "require": ["iss", "aud", "exp", "sub", "nonce"],
            },
            audience=settings.google_signin_client_id,
            issuer=ISSUERS,
            leeway=CLOCK_SKEW_SECONDS,
        )
    except jwt.InvalidTokenError as e:
        raise GoogleSignInError("Google's ID token isn't valid.") from e
    if claims["nonce"] != nonce:
        raise GoogleSignInError("The ID token belongs to another sign-in.")
    sub, email = claims["sub"], claims.get("email")
    if not isinstance(sub, str) or not sub or not isinstance(email, str) or not email:
        raise GoogleSignInError("The ID token names nobody.")
    return GoogleIdentity(sub=sub, email=email, email_verified=claims.get("email_verified") is True)

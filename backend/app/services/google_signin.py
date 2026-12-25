"""Sign in with Google: which JobBear account a Google account opens.

Flow:
    1. start(): make three random values (below) and the address of Google's page. The
       browser keeps them in a signed `flow` token and goes to Google.
    2. Google sends the browser back to {APP_URL}/auth/google with a one-time code.
    3. finish(code, state, flow): check that this browser started this sign-in, ask Google
       who it is, find or create the account.

What each random value stops:
    state     Someone sending you a link that signs you in to *their* account, so you'd put
              your job search in it. Their link has no matching `flow` in your browser.
    PKCE      A stolen code being used elsewhere: Google also wants the `verifier`.
    nonce     An ID token from another sign-in being used in this one.

The `flow` token is signed with JWT_SECRET, so the server keeps nothing between the steps.
Its audience is different from a session's, so neither can be used as the other.
"""

import base64
import hashlib
import hmac
import secrets
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta

import jwt
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.integrations.google_signin import GoogleIdentity, authorize_url
from app.models import User
from app.services.magic_link import get_or_create_user, may_sign_in, normalize_email

FLOW_AUDIENCE = "google-sign-in"
FLOW_MINUTES = 10

# (code, code_verifier, nonce) -> who Google says it is
FetchIdentity = Callable[[str, str, str], GoogleIdentity]


class InvalidFlowError(Exception):
    """This browser didn't start this sign-in, or started it too long ago."""


class UnverifiedEmailError(Exception):
    """Google hasn't checked that this person owns the email address."""


class NoAccountError(Exception):
    """No account for this email, and sign-up is closed."""


class LinkedElsewhereError(Exception):
    """The JobBear account with this email already belongs to a different Google account."""


@dataclass(frozen=True)
class Start:
    url: str
    flow: str


def available(settings: Settings) -> bool:
    return bool(settings.google_signin_client_id and settings.google_signin_client_secret)


def start(settings: Settings, now: datetime) -> Start:
    state, nonce, verifier = (secrets.token_urlsafe(32) for _ in range(3))
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
    flow = jwt.encode(
        {
            "aud": FLOW_AUDIENCE,
            "exp": now + timedelta(minutes=FLOW_MINUTES),
            "state": state,
            "nonce": nonce,
            "verifier": verifier,
        },
        settings.jwt_secret,
        algorithm=settings.jwt_algorithm,
    )
    url = authorize_url(
        settings, state=state, nonce=nonce, code_challenge=challenge.rstrip(b"=").decode()
    )
    return Start(url=url, flow=flow)


def finish(
    db: Session,
    settings: Settings,
    *,
    code: str,
    state: str,
    flow: str,
    now: datetime,
    fetch: FetchIdentity,
    source: str | None = None,
) -> User:
    """The account to sign in to. Raises one of the errors above, or GoogleSignInError."""
    try:
        claims = jwt.decode(
            flow,
            settings.jwt_secret,
            algorithms=[settings.jwt_algorithm],
            audience=FLOW_AUDIENCE,
            options={"require": ["aud", "exp", "state", "nonce", "verifier"]},
        )
    except jwt.InvalidTokenError as e:
        raise InvalidFlowError from e
    if not hmac.compare_digest(str(claims["state"]).encode(), state.encode()):
        raise InvalidFlowError
    identity = fetch(code, claims["verifier"], claims["nonce"])
    user = _account_for(db, settings, identity, source)
    user.last_login_at = now
    db.commit()
    return user


def _account_for(
    db: Session, settings: Settings, identity: GoogleIdentity, source: str | None
) -> User:
    """Google's permanent id first, then the email.

    The id goes first so that changing the email on a Google account doesn't lock its owner
    out. The JobBear email stays as it was: it is where sign-in links and receipts go.
    """
    known = db.scalar(select(User).where(User.google_sub == identity.sub))
    if known is not None:
        return known
    if not identity.email_verified:
        # Otherwise anyone could make a Google account with your address and open yours.
        raise UnverifiedEmailError
    email = normalize_email(identity.email)
    if not may_sign_in(db, settings, email):
        raise NoAccountError
    user = get_or_create_user(db, email, source)
    # Locked, so two first sign-ins at once can't each claim the account.
    db.refresh(user, with_for_update=True)
    if user.google_sub is None:
        user.google_sub = identity.sub
    elif user.google_sub != identity.sub:
        db.rollback()
        raise LinkedElsewhereError
    return user

from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, Request, status

from app.api.deps import CurrentUser, DbSession
from app.config import settings
from app.integrations.google_signin import GoogleSignInError, fetch_identity
from app.integrations.mailer import send_magic_link, send_no_account_notice
from app.schemas.auth import (
    GoogleFinish,
    GoogleStart,
    MagicLinkRequest,
    MagicLinkSent,
    Me,
    SignInMethods,
    TokenResponse,
    VerifyRequest,
)
from app.services import google_signin
from app.services.auth import create_access_token
from app.services.magic_link import InvalidLinkError, request_link, verify
from app.services.rate_limit import RateLimiter, visitor_key

link_requests = RateLimiter(window=timedelta(hours=1))
google_sign_ins = RateLimiter(window=timedelta(hours=1))

# Public: you can't have a token before signing in. main.py mounts it without the JWT check.
router = APIRouter(prefix="/auth", tags=["auth"])
# Needs a token like every other route.
me_router = APIRouter(prefix="/auth", tags=["auth"])


@router.post(
    "/magic-link",
    response_model=MagicLinkSent,
    status_code=status.HTTP_202_ACCEPTED,
    responses={429: {"description": "This visitor asked for too many links this hour."}},
)
def send_link(payload: MagicLinkRequest, request: Request, db: DbSession) -> MagicLinkSent:
    """Email a one-time sign-in link (or, for an address with no account, a notice saying
    so). 202 with the same body whatever the address; 429 depends only on the visitor.

    Whether the address may sign in, has asked too often, or the email failed, the answer
    is identical: a different answer would tell anyone which emails have an account.
    """
    now = datetime.now(UTC)
    if not link_requests.allow(visitor_key(request), settings.magic_link_max_per_ip_per_hour, now):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many sign-in links requested. Try again in an hour.",
        )
    request_link(
        db,
        settings,
        str(payload.email),
        now=now,
        send=lambda to, link: send_magic_link(settings, to, link),
        send_no_account=lambda to, url: send_no_account_notice(settings, to, url),
        source=payload.source,
    )
    return MagicLinkSent(delivery="log" if settings.email_provider == "log" else "email")


@router.post("/magic-link/verify", response_model=TokenResponse)
def verify_link(payload: VerifyRequest, db: DbSession) -> TokenResponse:
    """Exchange the token from the link for a session JWT. 400 if invalid, used or expired.

    A POST from the /auth/verify page, not a GET on the link itself: email scanners open
    links to check them, and a GET would burn the one-time token before you click.
    """
    try:
        user = verify(db, payload.token, now=datetime.now(UTC))
    except InvalidLinkError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)) from e
    return TokenResponse(access_token=create_access_token(str(user.id)))


@router.get("/methods", response_model=SignInMethods)
def methods() -> SignInMethods:
    """Which ways to sign in this server offers besides the email link."""
    return SignInMethods(google=google_signin.available(settings))


def _require_google() -> None:
    if not google_signin.available(settings):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not available here.")


@router.post("/google/start", response_model=GoogleStart)
def google_start() -> GoogleStart:
    """Where to send the browser to sign in with Google. 404 if this server doesn't offer it."""
    _require_google()
    begun = google_signin.start(settings, now=datetime.now(UTC))
    return GoogleStart(url=begun.url, flow=begun.flow)


# What the /auth/google page shows for each refusal (frontend/src/pages/GoogleSignIn.tsx).
GOOGLE_REFUSALS: dict[type[Exception], tuple[int, str]] = {
    google_signin.InvalidFlowError: (status.HTTP_400_BAD_REQUEST, "expired"),
    google_signin.UnverifiedEmailError: (status.HTTP_403_FORBIDDEN, "unverified"),
    google_signin.NoAccountError: (status.HTTP_403_FORBIDDEN, "no_account"),
    google_signin.LinkedElsewhereError: (status.HTTP_409_CONFLICT, "linked"),
    GoogleSignInError: (status.HTTP_502_BAD_GATEWAY, "google"),
}


@router.post("/google/finish", response_model=TokenResponse)
def google_finish(payload: GoogleFinish, request: Request, db: DbSession) -> TokenResponse:
    """Exchange what Google sent back for a session JWT.

    Saying "no account" is safe here, unlike in send_link: Google has just proved that the
    caller owns the address.
    """
    _require_google()
    now = datetime.now(UTC)
    limit = settings.magic_link_max_per_ip_per_hour
    if not google_sign_ins.allow(visitor_key(request), limit, now):
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="limit")
    try:
        user = google_signin.finish(
            db,
            settings,
            code=payload.code,
            state=payload.state,
            flow=payload.flow,
            now=now,
            fetch=lambda code, verifier, nonce: fetch_identity(
                settings, code=code, code_verifier=verifier, nonce=nonce
            ),
            source=payload.source,
        )
    except tuple(GOOGLE_REFUSALS) as e:
        status_code, reason = GOOGLE_REFUSALS[type(e)]
        raise HTTPException(status_code=status_code, detail=reason) from e
    return TokenResponse(access_token=create_access_token(str(user.id)))


@me_router.get("/me", response_model=Me)
def me(user: CurrentUser) -> Me:
    """Who is signed in."""
    return Me(id=user.id, email=user.email)

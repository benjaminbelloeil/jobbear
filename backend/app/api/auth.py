from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, Request, status

from app.api.deps import CurrentUser, DbSession
from app.config import settings
from app.integrations.mailer import send_magic_link, send_no_account_notice
from app.schemas.auth import MagicLinkRequest, MagicLinkSent, Me, TokenResponse, VerifyRequest
from app.services.auth import create_access_token
from app.services.magic_link import InvalidLinkError, request_link, verify
from app.services.rate_limit import RateLimiter, visitor_key

link_requests = RateLimiter(window=timedelta(hours=1))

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


@me_router.get("/me", response_model=Me)
def me(user: CurrentUser) -> Me:
    """Who is signed in."""
    return Me(id=user.id, email=user.email)

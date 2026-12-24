"""Hosted passes (6.8f): status, checkout, and the payment provider's webhook.

Thin on purpose: the rules live in services/billing.py and everything Polar-specific in
integrations/polar.py.
"""

import logging
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status

from app.api.deps import CurrentUser, DbSession
from app.config import settings
from app.integrations.polar import PolarProvider
from app.schemas.billing import (
    BillingRead,
    CheckoutRequest,
    CheckoutResponse,
    PauseUpdate,
    RenewalUpdate,
)
from app.services.billing import (
    Buyer,
    InvalidWebhookError,
    NoRenewalError,
    OrderNotRecordedError,
    PassKind,
    PauseError,
    PaymentProvider,
    PaymentProviderError,
    RenewalAlreadyOnError,
    RenewalEvent,
    TrialUnavailableError,
    apply_order_event,
    apply_renewal_event,
    billing_status,
    open_portal,
    pause_pass,
    resume_pass,
    set_auto_renew,
    start_auto_renew,
    start_checkout,
    start_trial,
)
from app.services.rate_limit import visitor_ip

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/billing", tags=["billing"])

# Polar is a machine, not a signed-in user: the webhook lives on its own router that
# main.py mounts without the JWT check. The signature check replaces it.
webhook_router = APIRouter(prefix="/billing", tags=["billing"])


def get_payment_provider() -> PaymentProvider:
    """The provider in use. A dependency so tests can swap in a fake."""
    return PolarProvider(settings)


Provider = Annotated[PaymentProvider, Depends(get_payment_provider)]


def _buyer(payload: CheckoutRequest, request: Request) -> Buyer:
    ip = visitor_ip(request)
    # A private address (local use) tells Polar nothing.
    return Buyer(currency=payload.currency, ip=str(ip) if ip and ip.is_global else None)


@router.get("", response_model=BillingRead)
def get_billing(db: DbSession, user: CurrentUser) -> BillingRead:
    """Trial or pass, when access ends, whether passes are on sale, and past purchases."""
    return billing_status(db, user, settings, datetime.now(UTC))


@router.post(
    "/trial",
    response_model=BillingRead,
    responses={409: {"description": "Already used, or a pass is running."}},
)
def begin_trial(db: DbSession, user: CurrentUser) -> BillingRead:
    """Start the account's 7 free days of email. Once per account, no card."""
    now = datetime.now(UTC)
    try:
        start_trial(db, user, settings, now)
    except TrialUnavailableError as e:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Your free days were already used."
        ) from e
    return billing_status(db, user, settings, now)


@router.patch(
    "/pause",
    response_model=BillingRead,
    responses={409: {"description": "Can't pause or resume now; `detail` says why."}},
)
def update_pause(payload: PauseUpdate, db: DbSession, user: CurrentUser) -> BillingRead:
    """Pause a Season Pass and keep its days, or resume it."""
    now = datetime.now(UTC)
    try:
        if payload.paused:
            pause_pass(db, user, settings, now)
        else:
            resume_pass(db, user, now)
    except PauseError as e:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(e)) from e
    return billing_status(db, user, settings, now)


@router.post(
    "/checkout",
    response_model=CheckoutResponse,
    responses={502: {"description": "The payment provider failed or isn't configured."}},
)
def create_checkout(
    payload: CheckoutRequest,
    request: Request,
    db: DbSession,
    user: CurrentUser,
    provider: Provider,
) -> CheckoutResponse:
    """Start buying a pass. The frontend sends the browser to the returned `url`.

    Nothing is recorded here: a checkout that is abandoned leaves no trace. Access changes
    only when the webhook says the order was paid.
    """
    try:
        url = start_checkout(
            db, provider, user, PassKind(payload.kind), settings, _buyer(payload, request)
        )
    except PaymentProviderError as e:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(e)) from e
    return CheckoutResponse(url=url)


@router.post(
    "/auto-renew",
    response_model=CheckoutResponse,
    responses={
        409: {"description": "Automatic renewal is already on, or the pass is paused."},
        502: {"description": "The payment provider failed or isn't configured."},
    },
)
def turn_on_auto_renew(
    payload: CheckoutRequest,
    request: Request,
    db: DbSession,
    user: CurrentUser,
    provider: Provider,
) -> CheckoutResponse:
    """Start turning automatic renewal on: the payment page where the card is saved.

    Off until the user finishes that page. Nothing is charged while they have days left.
    """
    try:
        url = start_auto_renew(
            db,
            provider,
            user,
            PassKind(payload.kind),
            settings,
            datetime.now(UTC),
            _buyer(payload, request),
        )
    except RenewalAlreadyOnError as e:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Automatic renewal is already on."
        ) from e
    except PauseError as e:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(e)) from e
    except PaymentProviderError as e:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(e)) from e
    return CheckoutResponse(url=url)


@router.patch(
    "/auto-renew",
    response_model=BillingRead,
    responses={
        404: {"description": "Automatic renewal was never turned on, or has ended."},
        409: {"description": "The pass is paused: resume it first."},
        502: {"description": "The payment provider failed: nothing changed."},
    },
)
def update_auto_renew(
    payload: RenewalUpdate, db: DbSession, user: CurrentUser, provider: Provider
) -> BillingRead:
    """Turn automatic renewal off, or back on before the current period ends."""
    now = datetime.now(UTC)
    try:
        set_auto_renew(db, provider, user, payload.enabled, settings, now)
    except NoRenewalError as e:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Automatic renewal isn't on."
        ) from e
    except PauseError as e:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(e)) from e
    except PaymentProviderError as e:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(e)) from e
    return billing_status(db, user, settings, now)


@router.post(
    "/portal",
    response_model=CheckoutResponse,
    responses={502: {"description": "The payment provider failed or isn't configured."}},
)
def create_portal_link(user: CurrentUser, provider: Provider) -> CheckoutResponse:
    """A link to the provider's page for changing the card and downloading receipts."""
    try:
        return CheckoutResponse(url=open_portal(provider, user, settings))
    except PaymentProviderError as e:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(e)) from e


@webhook_router.post(
    "/webhooks/polar",
    status_code=status.HTTP_202_ACCEPTED,
    responses={
        403: {"description": "Bad signature or timestamp: not from Polar."},
        409: {"description": "A refund for an order not recorded yet; Polar retries later."},
    },
)
async def polar_webhook(request: Request, db: DbSession, provider: Provider) -> Response:
    """Polar calls this when an order is paid or refunded, or a subscription changes.

    The raw body is read (not a Pydantic model), because the signature covers the exact
    bytes Polar sent. Every answer except 403 and 409 is 2xx: Polar retries anything else
    up to 10 times and turns the endpoint off after 10 failed events in a row, so an event
    we choose to ignore must still be acknowledged.

    `async def` only to await the body; the work after it is quick database writes.
    """
    body = await request.body()
    try:
        event = provider.parse_webhook(body, request.headers, datetime.now(UTC))
    except InvalidWebhookError as e:
        logger.warning("Rejected Polar webhook: %s", e)
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid webhook.") from e
    if event is None:
        return Response(status_code=status.HTTP_202_ACCEPTED)
    if isinstance(event, RenewalEvent):
        change = apply_renewal_event(db, provider.name, event, settings)
        logger.info("Polar subscription %s: %s", event.subscription_id, change)
        return Response(status_code=status.HTTP_202_ACCEPTED)
    try:
        outcome = apply_order_event(db, provider.name, event, settings, datetime.now(UTC))
    except OrderNotRecordedError as e:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(e)) from e
    logger.info("Polar order %s: %s", event.order_id, outcome)
    return Response(status_code=status.HTTP_202_ACCEPTED)

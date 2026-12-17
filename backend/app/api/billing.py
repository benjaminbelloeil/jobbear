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
from app.schemas.billing import BillingRead, CheckoutRequest, CheckoutResponse
from app.services.billing import (
    InvalidWebhookError,
    OrderNotRecordedError,
    PassKind,
    PaymentProvider,
    PaymentProviderError,
    apply_order_event,
    billing_status,
    start_checkout,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/billing", tags=["billing"])

# Polar is a machine, not a signed-in user: the webhook lives on its own router that
# main.py mounts without the JWT check. The signature check replaces it.
webhook_router = APIRouter(prefix="/billing", tags=["billing"])


def get_payment_provider() -> PaymentProvider:
    """The provider in use. A dependency so tests can swap in a fake."""
    return PolarProvider(settings)


Provider = Annotated[PaymentProvider, Depends(get_payment_provider)]


@router.get("", response_model=BillingRead)
def get_billing(db: DbSession, user: CurrentUser) -> BillingRead:
    """Trial or pass, when access ends, whether passes are on sale, and past purchases."""
    return billing_status(db, user, settings, datetime.now(UTC))


@router.post(
    "/checkout",
    response_model=CheckoutResponse,
    responses={502: {"description": "The payment provider failed or isn't configured."}},
)
def create_checkout(
    payload: CheckoutRequest, user: CurrentUser, provider: Provider
) -> CheckoutResponse:
    """Start buying a pass. The frontend sends the browser to the returned `url`.

    Nothing is recorded here: a checkout that is abandoned leaves no trace. Access changes
    only when the webhook says the order was paid.
    """
    try:
        url = start_checkout(provider, user, PassKind(payload.kind), settings)
    except PaymentProviderError as e:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(e)) from e
    return CheckoutResponse(url=url)


@webhook_router.post(
    "/webhooks/polar",
    status_code=status.HTTP_202_ACCEPTED,
    responses={
        403: {"description": "Bad signature or timestamp: not from Polar."},
        409: {"description": "A refund for an order not recorded yet; Polar retries later."},
    },
)
async def polar_webhook(request: Request, db: DbSession, provider: Provider) -> Response:
    """Polar calls this when an order is paid or refunded.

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
    try:
        outcome = apply_order_event(db, provider.name, event, settings, datetime.now(UTC))
    except OrderNotRecordedError as e:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(e)) from e
    logger.info("Polar order %s: %s", event.order_id, outcome)
    return Response(status_code=status.HTTP_202_ACCEPTED)

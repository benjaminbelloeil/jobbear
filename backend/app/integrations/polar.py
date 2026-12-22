"""Polar (polar.sh), the merchant of record that sells hosted passes (6.8f).

The only file that knows Polar exists: its URLs, its JSON shapes, its webhook signature.
It implements `services.billing.PaymentProvider`, so moving to another provider (the first
pick, Lemon Squeezy, is shutting down) means writing one new file like this one.

Two calls, both plain HTTP with httpx rather than Polar's SDK: they are small enough to
read in full, and nothing here then breaks when the SDK changes its versioned imports.

- Checkout: `POST /v1/checkouts/` returns a hosted payment page `url`. We pass our user id
  as `external_customer_id`, so the paid order comes back with `customer.external_id`
  and we know whose pass it is without matching emails.
- Webhooks: Polar signs each delivery with the Standard Webhooks scheme. See
  `verify_signature`.
"""

import base64
import binascii
import contextlib
import hashlib
import hmac
import json
import logging
from collections.abc import Mapping
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx

from app.config import Settings
from app.services.billing import (
    InvalidWebhookError,
    OrderEvent,
    PaymentProviderError,
)

logger = logging.getLogger(__name__)

API_URLS = {
    "sandbox": "https://sandbox-api.polar.sh",
    "production": "https://api.polar.sh",
}
# Polar versions its API by header; the payload shapes below were read for this version.
API_VERSION = "2026-10"
TIMEOUT_SECONDS = 15
# A signed delivery older or newer than this is refused, so a captured request can't be
# replayed later. Five minutes is the Standard Webhooks default and what Polar's SDKs use.
TIMESTAMP_TOLERANCE = timedelta(minutes=5)


class PolarProvider:
    name = "polar"

    def __init__(self, settings: Settings, client: httpx.Client | None = None) -> None:
        self._token = settings.polar_access_token
        self._secret = settings.polar_webhook_secret
        self._base_url = API_URLS[settings.polar_server]
        # Tests pass a client with a fake transport; real use makes its own.
        self._client = client

    def create_checkout(
        self, *, product_id: str, user_id: int, email: str, success_url: str
    ) -> str:
        """Open a checkout for one pass and return the URL of Polar's payment page."""
        body = {
            "products": [product_id],
            "external_customer_id": str(user_id),
            # Prefills the form; the buyer can still change it.
            "customer_email": email,
            # Copied to the order. A second way to find the user if external_id is missing.
            "metadata": {"user_id": user_id},
            # Polar swaps {CHECKOUT_ID} for the real id when it sends the buyer back.
            "success_url": success_url,
        }
        try:
            response = self._http().post(
                f"{self._base_url}/v1/checkouts/",
                json=body,
                headers={
                    "Authorization": f"Bearer {self._token}",
                    "Polar-Version": API_VERSION,
                },
                timeout=TIMEOUT_SECONDS,
            )
        except httpx.HTTPError as e:
            raise PaymentProviderError("Polar did not answer.") from e
        if response.status_code >= 400:
            # The body says why (bad product id, wrong token...). It holds no card data.
            logger.error("Polar checkout failed: %s %s", response.status_code, response.text)
            raise PaymentProviderError(f"Polar refused the checkout ({response.status_code}).")
        url = response.json().get("url")
        if not isinstance(url, str):
            raise PaymentProviderError("Polar's answer had no checkout URL.")
        return url

    def parse_webhook(
        self, body: bytes, headers: Mapping[str, str], now: datetime
    ) -> OrderEvent | None:
        """Check the signature, then turn the event into an OrderEvent.

        Raises InvalidWebhookError if the signature or timestamp is wrong. Returns None for
        events we don't act on (Polar sends many types; the endpoint only subscribes to two,
        but a wider subscription must not cause errors).
        """
        verify_signature(self._secret, body, headers, now)
        try:
            event = json.loads(body)
        except ValueError as e:
            raise InvalidWebhookError("Body is not JSON.") from e
        return order_event_from_payload(event)

    def _http(self) -> httpx.Client:
        if self._client is None:
            self._client = httpx.Client()
        return self._client


def verify_signature(secret: str, body: bytes, headers: Mapping[str, str], now: datetime) -> None:
    """Standard Webhooks check (standardwebhooks.com). Raises InvalidWebhookError.

    Polar sends three headers: `webhook-id`, `webhook-timestamp` (Unix seconds) and
    `webhook-signature`, a space-separated list of `v1,<base64 HMAC-SHA256>`. The signed
    text is `{id}.{timestamp}.{raw body}`: the id and time are inside the signature, so an
    attacker can neither change the body nor replay an old delivery with a fresh time.

    - The raw bytes are checked, never re-serialised JSON: re-encoding can reorder keys or
      change spacing, and then a genuine signature would no longer match.
    - `hmac.compare_digest` compares in constant time, so the answer time leaks nothing.
    - Several signatures can be listed (while a secret is being rotated); any match counts.
    """
    if not secret:
        # Billing without a secret would accept nothing; say so clearly instead.
        raise InvalidWebhookError("POLAR_WEBHOOK_SECRET is not set.")
    lowered = {key.lower(): value for key, value in headers.items()}
    msg_id = lowered.get("webhook-id")
    timestamp = lowered.get("webhook-timestamp")
    signatures = lowered.get("webhook-signature")
    if not msg_id or not timestamp or not signatures:
        raise InvalidWebhookError("Missing webhook headers.")

    try:
        sent_at = datetime.fromtimestamp(int(timestamp), tz=UTC)
    except (ValueError, OverflowError, OSError) as e:
        raise InvalidWebhookError("Bad webhook timestamp.") from e
    if abs(now - sent_at) > TIMESTAMP_TOLERANCE:
        raise InvalidWebhookError("Webhook timestamp is too old or in the future.")

    signed = msg_id.encode() + b"." + timestamp.encode() + b"." + body
    expected = [
        base64.b64encode(hmac.new(key, signed, hashlib.sha256).digest()).decode()
        for key in _signing_keys(secret)
    ]
    for candidate in signatures.split():
        version, _, value = candidate.partition(",")
        if version == "v1" and any(hmac.compare_digest(value, e) for e in expected):
            return
    raise InvalidWebhookError("Signature does not match.")


def _signing_keys(secret: str) -> list[bytes]:
    """The HMAC keys a Polar secret may stand for.

    Standard Webhooks: the secret is `whsec_` + base64 of the key bytes. Polar's endpoints
    created before 8 Sept 2026 instead used the UTF-8 bytes of the whole `whsec_...` string.
    Polar's own SDKs try both, so we do too; a key only matters if its HMAC matches.
    """
    keys = [secret.encode()]
    if secret.startswith("whsec_"):
        with contextlib.suppress(binascii.Error, ValueError):
            keys.insert(0, base64.b64decode(secret.removeprefix("whsec_"), validate=True))
    return keys


def order_event_from_payload(event: Any) -> OrderEvent | None:
    """`order.paid` -> a paid event, `order.refunded` (full refund) -> a refund event.

    Everything else, including a partial refund, gives None: a partial refund is a goodwill
    gesture on the price, not taking the pass back.
    """
    if not isinstance(event, dict):
        raise InvalidWebhookError("Event is not an object.")
    event_type = event.get("type")
    data = event.get("data")
    if event_type not in ("order.paid", "order.refunded") or not isinstance(data, dict):
        return None
    if event_type == "order.refunded" and data.get("status") != "refunded":
        return None

    order_id = data.get("id")
    product_id = data.get("product_id")
    if not isinstance(order_id, str) or not isinstance(product_id, str):
        raise InvalidWebhookError("Order without id or product_id.")
    return OrderEvent(
        kind="paid" if event_type == "order.paid" else "refunded",
        order_id=order_id,
        product_id=product_id,
        user_id=_user_id(data),
        amount=_int(data.get("total_amount")),
        currency=str(data.get("currency") or "usd")[:3],
    )


def _user_id(order: dict[str, Any]) -> int | None:
    """Our user id: the customer's external id, else the checkout metadata we set."""
    customer = order.get("customer")
    candidates = [
        customer.get("external_id") if isinstance(customer, dict) else None,
        (order.get("metadata") or {}).get("user_id"),
    ]
    for candidate in candidates:
        if isinstance(candidate, int | str) and str(candidate).isdigit():
            return int(candidate)
    return None


def _int(value: Any) -> int:
    return value if isinstance(value, int) else 0

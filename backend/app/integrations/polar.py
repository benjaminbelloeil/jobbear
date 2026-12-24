"""Polar (polar.sh), the merchant of record that sells hosted passes (6.8f).

The only file that knows Polar exists: its URLs, its JSON shapes, its webhook signature.
It implements `services.billing.PaymentProvider`, so moving to another provider (the first
pick, Lemon Squeezy, is shutting down) means writing one new file like this one.

Plain HTTP calls with httpx rather than Polar's SDK: they are small enough to
read in full, and nothing here then breaks when the SDK changes its versioned imports.

- Checkout: `POST /v1/checkouts/` returns a hosted payment page `url`. We pass our user id
  as `external_customer_id`, so the paid order comes back with `customer.external_id`
  and we know whose pass it is without matching emails.
- Automatic renewal is a Polar subscription. The checkout is the same call with a recurring
  product; days already paid for become its free "trial", so the card is saved now and
  charged later. `PATCH /v1/subscriptions/{id}` turns it off or back on, `DELETE` ends it.
- Customer portal: `POST /v1/customer-sessions/` returns a signed-in link to Polar's page
  for changing the card and downloading receipts.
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
    Buyer,
    InvalidWebhookError,
    OrderEvent,
    PaymentProviderError,
    RenewalEvent,
)

logger = logging.getLogger(__name__)

DEFAULT_BUYER = Buyer()

API_URLS = {
    "sandbox": "https://sandbox-api.polar.sh",
    "production": "https://api.polar.sh",
}
# Polar versions its API by header; the payload shapes below were read for this version.
API_VERSION = "2026-10"
TIMEOUT_SECONDS = 15
MAX_TRIAL_DAYS = 1000  # Polar's limit for a checkout's trial
# Subscription statuses that never charge again.
ENDED_STATUSES = {"canceled", "unpaid", "incomplete_expired"}
# The customer has to act (new card) before Polar can charge.
FAILED_STATUSES = {"past_due", "trial_ended"}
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
        self,
        *,
        product_id: str,
        user_id: int,
        email: str,
        success_url: str,
        first_charge_in_days: int = 0,
        discount_id: str | None = None,
        buyer: Buyer = DEFAULT_BUYER,
    ) -> str:
        """Open a checkout and return the URL of Polar's payment page.

        `first_charge_in_days` only makes sense for a recurring product: the card is saved
        now and first charged after that many days.
        """
        body: dict[str, Any] = {
            "products": [product_id],
            "external_customer_id": str(user_id),
            # Prefills the form; the buyer can still change it.
            "customer_email": email,
            # Copied to the order and the subscription: a second way to find the user if
            # external_id is missing.
            "metadata": {"user_id": user_id},
            # Polar swaps {CHECKOUT_ID} for the real id when it sends the buyer back.
            "success_url": success_url,
            # Said outright, not left to Polar's guess from the IP: the two could disagree,
            # and then the buyer would be charged something else than the page showed.
            "currency": buyer.currency,
        }
        if buyer.ip:
            body["customer_ip_address"] = buyer.ip
        if discount_id:
            body["discount_id"] = discount_id
            # The buyer can't swap it for a code of their own.
            body["allow_discount_codes"] = False
        if first_charge_in_days > 0:
            body["trial_interval"] = "day"
            body["trial_interval_count"] = min(first_charge_in_days, MAX_TRIAL_DAYS)
        answer = self._call("POST", "/v1/checkouts/", json=body)
        return _url(answer.json(), "url")

    def set_renewal(self, subscription_id: str, *, enabled: bool) -> RenewalEvent:
        """Turn a subscription off at the end of its period, or undo that."""
        answer = self._call(
            "PATCH",
            f"/v1/subscriptions/{subscription_id}",
            json={"cancel_at_period_end": not enabled},
        )
        event = renewal_event_from_subscription(answer.json())
        if event is None:
            raise PaymentProviderError("Polar's answer wasn't a subscription.")
        return event

    def end_renewal(self, subscription_id: str) -> None:
        """End a subscription now. One that is already over counts as success."""
        self._call(
            "DELETE",
            f"/v1/subscriptions/{subscription_id}",
            already_done=("AlreadyCanceledSubscription", "ResourceNotFound"),
        )

    def customer_portal(self, *, user_id: int, return_url: str) -> str:
        answer = self._call(
            "POST",
            "/v1/customer-sessions/",
            json={"external_customer_id": str(user_id), "return_url": return_url},
        )
        return _url(answer.json(), "customer_portal_url")

    def _call(
        self,
        method: str,
        path: str,
        json: dict[str, Any] | None = None,
        already_done: tuple[str, ...] = (),
    ) -> httpx.Response:
        """One API call. Raises PaymentProviderError for anything but success.

        `already_done`: Polar error names that mean the work was done before. Matched by
        name, not status: a 403 is also what a token without the right scope gets, and
        taking that for "already canceled" would leave the card being charged.
        """
        try:
            response = self._http().request(
                method,
                f"{self._base_url}{path}",
                json=json,
                headers={
                    "Authorization": f"Bearer {self._token}",
                    "Polar-Version": API_VERSION,
                },
                timeout=TIMEOUT_SECONDS,
            )
        except httpx.HTTPError as e:
            raise PaymentProviderError("Polar did not answer.") from e
        if response.status_code >= 400:
            if already_done and _error_name(response) in already_done:
                return response
            # The body says why (bad product id, wrong token...). It holds no card data.
            logger.error(
                "Polar %s %s failed: %s %s", method, path, response.status_code, response.text
            )
            raise PaymentProviderError(f"Polar refused the request ({response.status_code}).")
        return response

    def parse_webhook(
        self, body: bytes, headers: Mapping[str, str], now: datetime
    ) -> OrderEvent | RenewalEvent | None:
        """Check the signature, then turn the event into one of ours.

        Raises InvalidWebhookError if the signature or timestamp is wrong. Returns None for
        events we don't act on (Polar sends many types, and an endpoint subscribed to more
        than we need must not cause errors).
        """
        verify_signature(self._secret, body, headers, now)
        try:
            event = json.loads(body)
        except ValueError as e:
            raise InvalidWebhookError("Body is not JSON.") from e
        if isinstance(event, dict) and str(event.get("type")).startswith("subscription."):
            # Every subscription event carries the whole subscription, so they all mean the
            # same to us: "this is its state now".
            return renewal_event_from_subscription(event.get("data"))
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

    subscription = data.get("subscription")
    if event_type == "order.paid":
        if (
            isinstance(subscription, dict)
            and subscription.get("status") == "trialing"
            and not _int(data.get("total_amount"))
        ):
            # Turning renewal on while days are left: nothing was paid, so nothing is added.
            return None
        if data.get("billing_reason") in ("subscription_update", "subscription_meter_cycle"):
            # A plan switched in Polar's portal charges only the price difference, which is
            # no whole pass. Off in our setup (docs/deploying.md); needs a person if it happens.
            logger.error("Order %s is a plan change; no days were added", data.get("id"))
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
        automatic=data.get("subscription_id") is not None,
        discount_id=data.get("discount_id"),
    )


def renewal_event_from_subscription(data: Any) -> RenewalEvent | None:
    """A Polar subscription as a RenewalEvent. None while its checkout isn't finished."""
    if not isinstance(data, dict):
        raise InvalidWebhookError("Subscription is not an object.")
    status = data.get("status")
    if status == "incomplete":
        return None
    subscription_id = data.get("id")
    product_id = data.get("product_id")
    updated_at = _time(data.get("modified_at")) or _time(data.get("created_at"))
    if (
        not isinstance(subscription_id, str)
        or not isinstance(product_id, str)
        or updated_at is None
    ):
        raise InvalidWebhookError("Subscription without id, product_id or a time.")
    ended_at = _time(data.get("ended_at"))
    if ended_at is None and status in ENDED_STATUSES:
        ended_at = updated_at
    period_end = _time(data.get("current_period_end"))
    return RenewalEvent(
        subscription_id=subscription_id,
        product_id=product_id,
        user_id=_user_id(data),
        amount=_int(data.get("amount")),
        currency=str(data.get("currency") or "usd")[:3],
        next_charge_at=(_time(data.get("trial_end")) or period_end)
        if status == "trialing"
        else period_end,
        cancel_at_period_end=data.get("cancel_at_period_end") is True,
        payment_failed=status in FAILED_STATUSES,
        ended_at=ended_at,
        updated_at=updated_at,
    )


def _user_id(data: dict[str, Any]) -> int | None:
    """Our user id: the customer's external id, else the checkout metadata we set."""
    customer = data.get("customer")
    candidates = [
        customer.get("external_id") if isinstance(customer, dict) else None,
        (data.get("metadata") or {}).get("user_id"),
    ]
    for candidate in candidates:
        if isinstance(candidate, int | str) and str(candidate).isdigit():
            return int(candidate)
    return None


def _int(value: Any) -> int:
    return value if isinstance(value, int) else 0


def _time(value: Any) -> datetime | None:
    """An ISO 8601 time from Polar, or None if missing or not one."""
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)


def _url(answer: Any, field: str) -> str:
    url = answer.get(field) if isinstance(answer, dict) else None
    if not isinstance(url, str):
        raise PaymentProviderError(f"Polar's answer had no {field}.")
    return url


def _error_name(response: httpx.Response) -> str | None:
    try:
        body = response.json()
    except ValueError:
        return None
    name = body.get("error") if isinstance(body, dict) else None
    return name if isinstance(name, str) else None

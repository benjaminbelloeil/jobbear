"""The Polar adapter (integrations/polar.py): webhook signatures, payloads, checkout calls."""

import base64
import hashlib
import hmac
import json
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest

from app.config import Settings
from app.integrations.polar import PolarProvider, order_event_from_payload, verify_signature
from app.services.billing import InvalidWebhookError, PaymentProviderError

NOW = datetime(2026, 12, 17, 12, 0, tzinfo=UTC)
KEY = b"0123456789abcdef0123456789abcdef"
SECRET = "whsec_" + base64.b64encode(KEY).decode()


def sign(
    body: bytes, *, key: bytes = KEY, msg_id: str = "msg_1", sent_at: datetime = NOW
) -> dict[str, str]:
    """Headers exactly as Polar would send them for this body (Standard Webhooks)."""
    timestamp = str(int(sent_at.timestamp()))
    signed = f"{msg_id}.{timestamp}.".encode() + body
    signature = base64.b64encode(hmac.new(key, signed, hashlib.sha256).digest()).decode()
    return {
        "webhook-id": msg_id,
        "webhook-timestamp": timestamp,
        "webhook-signature": f"v1,{signature}",
    }


def order_payload(event_type: str = "order.paid", **data: Any) -> dict[str, Any]:
    return {
        "type": event_type,
        "timestamp": NOW.isoformat(),
        "data": {
            "id": "ord_1",
            "status": "paid",
            "product_id": "prod_30",
            "total_amount": 1200,
            "currency": "usd",
            "customer": {"external_id": "42"},
            "metadata": {"user_id": 42},
            **data,
        },
    }


# --- Signature --------------------------------------------------------------------------

BODY = b'{"type":"order.paid"}'


def test_genuine_signature_passes() -> None:
    verify_signature(SECRET, BODY, sign(BODY), NOW)


def test_headers_are_matched_whatever_their_case() -> None:
    headers = {key.upper(): value for key, value in sign(BODY).items()}
    verify_signature(SECRET, BODY, headers, NOW)


def test_secret_from_before_september_2026_also_works() -> None:
    # Older Polar endpoints signed with the UTF-8 bytes of the whole "whsec_..." string.
    verify_signature(SECRET, BODY, sign(BODY, key=SECRET.encode()), NOW)


def test_any_listed_signature_may_match() -> None:
    headers = sign(BODY)
    headers["webhook-signature"] = "v1,bm90LXRoaXMtb25l " + headers["webhook-signature"]
    verify_signature(SECRET, BODY, headers, NOW)


@pytest.mark.parametrize(
    ("headers", "body", "now"),
    [
        (sign(BODY, key=b"another key"), BODY, NOW),  # signed with another secret
        (sign(BODY), b'{"type":"order.paid", "x": 1}', NOW),  # body changed after signing
        (sign(BODY, sent_at=NOW - timedelta(minutes=6)), BODY, NOW),  # replayed later
        (sign(BODY, sent_at=NOW + timedelta(minutes=6)), BODY, NOW),  # from the future
        ({}, BODY, NOW),  # no headers at all
        ({**sign(BODY), "webhook-timestamp": "yesterday"}, BODY, NOW),
    ],
    ids=["wrong-key", "changed-body", "too-old", "future", "no-headers", "bad-timestamp"],
)
def test_forged_or_stale_webhooks_are_refused(
    headers: dict[str, str], body: bytes, now: datetime
) -> None:
    with pytest.raises(InvalidWebhookError):
        verify_signature(SECRET, body, headers, now)


def test_an_empty_secret_refuses_everything() -> None:
    with pytest.raises(InvalidWebhookError, match="POLAR_WEBHOOK_SECRET"):
        verify_signature("", BODY, sign(BODY, key=b""), NOW)


# --- Payloads ---------------------------------------------------------------------------


def test_paid_order_becomes_a_paid_event() -> None:
    event = order_event_from_payload(order_payload())
    assert event is not None
    assert (event.kind, event.order_id, event.product_id) == ("paid", "ord_1", "prod_30")
    assert (event.user_id, event.amount, event.currency) == (42, 1200, "usd")


def test_user_comes_from_metadata_when_the_customer_has_no_external_id() -> None:
    event = order_event_from_payload(order_payload(customer={"external_id": None}))
    assert event is not None and event.user_id == 42


def test_unknown_user_is_none_not_an_error() -> None:
    event = order_event_from_payload(order_payload(customer={}, metadata={}))
    assert event is not None and event.user_id is None


def test_full_refund_becomes_a_refund_event() -> None:
    event = order_event_from_payload(order_payload("order.refunded", status="refunded"))
    assert event is not None and event.kind == "refunded"


@pytest.mark.parametrize(
    "payload",
    [
        order_payload("order.refunded", status="partially_refunded"),
        order_payload("order.created"),
        order_payload("checkout.updated"),
    ],
    ids=["partial-refund", "order-created", "other-type"],
)
def test_events_we_dont_act_on_give_none(payload: dict[str, Any]) -> None:
    assert order_event_from_payload(payload) is None


def test_order_without_an_id_is_invalid() -> None:
    with pytest.raises(InvalidWebhookError):
        order_event_from_payload(order_payload(id=None))


def test_parse_webhook_checks_the_signature_first() -> None:
    provider = PolarProvider(Settings(_env_file=None, polar_webhook_secret=SECRET))
    body = json.dumps(order_payload()).encode()

    event = provider.parse_webhook(body, sign(body), NOW)
    assert event is not None and event.order_id == "ord_1"
    with pytest.raises(InvalidWebhookError):
        provider.parse_webhook(body, sign(body, key=b"forged"), NOW)


# --- Checkout ---------------------------------------------------------------------------


def provider_answering(
    status: int, answer: dict[str, Any], seen: list[httpx.Request]
) -> PolarProvider:
    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(status, json=answer)

    settings = Settings(_env_file=None, polar_access_token="polar_oat_test", polar_server="sandbox")
    return PolarProvider(settings, client=httpx.Client(transport=httpx.MockTransport(handler)))


def test_checkout_sends_the_user_id_and_returns_polars_url() -> None:
    seen: list[httpx.Request] = []
    provider = provider_answering(201, {"url": "https://sandbox.polar.sh/checkout/abc"}, seen)

    url = provider.create_checkout(
        product_id="prod_30", user_id=42, email="a@b.test", success_url="https://app/s"
    )

    assert url == "https://sandbox.polar.sh/checkout/abc"
    (request,) = seen
    assert str(request.url) == "https://sandbox-api.polar.sh/v1/checkouts/"
    assert request.headers["Authorization"] == "Bearer polar_oat_test"
    body = json.loads(request.content)
    assert body["products"] == ["prod_30"]
    assert body["external_customer_id"] == "42"
    assert body["metadata"] == {"user_id": 42}
    assert body["success_url"] == "https://app/s"


def test_production_uses_the_production_api() -> None:
    provider = PolarProvider(Settings(_env_file=None, polar_server="production"))
    assert provider._base_url == "https://api.polar.sh"


def test_a_refused_checkout_raises() -> None:
    provider = provider_answering(422, {"detail": "bad product"}, [])
    with pytest.raises(PaymentProviderError, match="422"):
        provider.create_checkout(product_id="x", user_id=1, email="a@b.test", success_url="u")

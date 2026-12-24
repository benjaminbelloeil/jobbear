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
from app.integrations.polar import (
    PolarProvider,
    order_event_from_payload,
    renewal_event_from_subscription,
    verify_signature,
)
from app.services.billing import Buyer, InvalidWebhookError, OrderEvent, PaymentProviderError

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
    assert isinstance(event, OrderEvent) and event.order_id == "ord_1"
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


def test_a_discount_is_applied_and_cannot_be_swapped_for_a_code() -> None:
    seen: list[httpx.Request] = []
    provider = provider_answering(201, {"url": "https://sandbox.polar.sh/checkout/abc"}, seen)
    checkout: dict[str, Any] = {
        "product_id": "p",
        "user_id": 1,
        "email": "a@b.test",
        "success_url": "https://a",
    }

    provider.create_checkout(**checkout, discount_id="disc_30")
    provider.create_checkout(**checkout)

    discounted, plain = (json.loads(request.content) for request in seen)
    assert (discounted["discount_id"], discounted["allow_discount_codes"]) == ("disc_30", False)
    assert "discount_id" not in plain


def test_checkout_uses_the_currency_shown_and_the_buyers_own_ip() -> None:
    seen: list[httpx.Request] = []
    provider = provider_answering(201, {"url": "https://sandbox.polar.sh/checkout/abc"}, seen)
    checkout: dict[str, Any] = {
        "product_id": "p",
        "user_id": 1,
        "email": "a@b.test",
        "success_url": "https://a",
    }

    provider.create_checkout(**checkout, buyer=Buyer(currency="mxn", ip="189.203.0.1"))
    provider.create_checkout(**checkout)

    mexico, unknown = (json.loads(request.content) for request in seen)
    assert (mexico["currency"], mexico["customer_ip_address"]) == ("mxn", "189.203.0.1")
    assert unknown["currency"] == "usd" and "customer_ip_address" not in unknown


def test_a_paid_order_says_which_discount_it_used() -> None:
    event = order_event_from_payload(order_payload(discount_id="disc_30"))
    assert event is not None and event.discount_id == "disc_30"


def test_production_uses_the_production_api() -> None:
    provider = PolarProvider(Settings(_env_file=None, polar_server="production"))
    assert provider._base_url == "https://api.polar.sh"


def test_a_refused_checkout_raises() -> None:
    provider = provider_answering(422, {"detail": "bad product"}, [])
    with pytest.raises(PaymentProviderError, match="422"):
        provider.create_checkout(product_id="x", user_id=1, email="a@b.test", success_url="u")


def test_a_first_charge_later_is_sent_as_a_trial() -> None:
    seen: list[httpx.Request] = []
    provider = provider_answering(201, {"url": "https://polar/x"}, seen)
    common = {"product_id": "renew_30", "user_id": 1, "email": "a@b.test", "success_url": "u"}

    provider.create_checkout(**common, first_charge_in_days=12)  # type: ignore[arg-type]
    provider.create_checkout(**common, first_charge_in_days=5000)  # type: ignore[arg-type]
    provider.create_checkout(**common)  # type: ignore[arg-type]

    later, capped, today = (json.loads(request.content) for request in seen)
    assert (later["trial_interval"], later["trial_interval_count"]) == ("day", 12)
    assert capped["trial_interval_count"] == 1000  # Polar's limit
    assert "trial_interval" not in today


# --- Automatic renewal ------------------------------------------------------------------


def subscription(**data: Any) -> dict[str, Any]:
    return {
        "id": "sub_1",
        "status": "active",
        "product_id": "renew_30",
        "amount": 1200,
        "currency": "usd",
        "created_at": "2026-12-01T00:00:00Z",
        "modified_at": "2026-12-17T00:00:00Z",
        "current_period_end": "2027-01-10T00:00:00Z",
        "trial_end": None,
        "cancel_at_period_end": False,
        "ended_at": None,
        "customer": {"external_id": "42"},
        "metadata": {},
        **data,
    }


def test_an_active_subscription_says_when_it_charges_next() -> None:
    event = renewal_event_from_subscription(subscription())
    assert event is not None
    assert (event.subscription_id, event.user_id, event.amount) == ("sub_1", 42, 1200)
    assert event.next_charge_at == datetime(2027, 1, 10, tzinfo=UTC)
    assert not (event.cancel_at_period_end or event.payment_failed or event.ended_at)


def test_before_the_first_charge_the_date_is_the_trials_end() -> None:
    event = renewal_event_from_subscription(
        subscription(status="trialing", trial_end="2026-12-29T00:00:00Z", current_period_end=None)
    )
    assert event is not None and event.next_charge_at == datetime(2026, 12, 29, tzinfo=UTC)


@pytest.mark.parametrize("status", ["past_due", "trial_ended"])
def test_a_failed_charge_is_marked(status: str) -> None:
    event = renewal_event_from_subscription(subscription(status=status))
    assert event is not None and event.payment_failed and event.ended_at is None


@pytest.mark.parametrize("status", ["canceled", "unpaid", "incomplete_expired"])
def test_an_ended_subscription_has_an_end_even_if_polar_sends_none(status: str) -> None:
    event = renewal_event_from_subscription(subscription(status=status))
    assert event is not None and event.ended_at is not None


def test_an_unfinished_checkout_is_not_a_renewal_yet() -> None:
    assert renewal_event_from_subscription(subscription(status="incomplete")) is None


def test_a_subscription_without_an_id_is_invalid() -> None:
    with pytest.raises(InvalidWebhookError):
        renewal_event_from_subscription(subscription(id=None))


def test_a_renewal_charge_is_marked_automatic() -> None:
    by_hand = order_event_from_payload(order_payload())
    charged = order_event_from_payload(
        order_payload(subscription_id="sub_1", billing_reason="subscription_cycle")
    )
    assert by_hand is not None and not by_hand.automatic
    assert charged is not None and charged.automatic


def test_turning_renewal_on_with_days_left_adds_no_free_pass() -> None:
    """Polar sends a $0 paid order when a trial starts; it must not count as a purchase."""
    free = order_payload(
        total_amount=0, subscription_id="sub_1", subscription=subscription(status="trialing")
    )
    assert order_event_from_payload(free) is None
    # A 100% discount is also $0 but isn't a trial: that one is a real pass.
    discounted = order_payload(
        total_amount=0, subscription_id="sub_1", subscription=subscription(status="active")
    )
    assert order_event_from_payload(discounted) is not None


def test_a_plan_change_is_not_a_pass() -> None:
    assert order_event_from_payload(order_payload(billing_reason="subscription_update")) is None


@pytest.mark.parametrize("enabled", [True, False])
def test_set_renewal_patches_the_subscription(enabled: bool) -> None:
    seen: list[httpx.Request] = []
    provider = provider_answering(200, subscription(cancel_at_period_end=not enabled), seen)

    event = provider.set_renewal("sub_1", enabled=enabled)

    (request,) = seen
    assert (request.method, request.url.path) == ("PATCH", "/v1/subscriptions/sub_1")
    assert json.loads(request.content) == {"cancel_at_period_end": not enabled}
    assert event.cancel_at_period_end is not enabled


def test_ending_a_subscription_that_is_already_over_is_fine() -> None:
    seen: list[httpx.Request] = []
    provider_answering(403, {"error": "AlreadyCanceledSubscription"}, seen).end_renewal("sub_1")
    provider_answering(404, {"error": "ResourceNotFound"}, seen).end_renewal("sub_1")
    assert [request.method for request in seen] == ["DELETE", "DELETE"]


def test_a_token_without_permission_is_not_mistaken_for_already_over() -> None:
    provider = provider_answering(403, {"error": "insufficient_scope"}, [])
    with pytest.raises(PaymentProviderError, match="403"):
        provider.end_renewal("sub_1")


def test_portal_link_is_for_this_customer() -> None:
    seen: list[httpx.Request] = []
    provider = provider_answering(201, {"customer_portal_url": "https://polar/portal"}, seen)
    url = provider.customer_portal(user_id=42, return_url="https://app/s")
    assert url == "https://polar/portal"
    body = json.loads(seen[0].content)
    assert body == {"external_customer_id": "42", "return_url": "https://app/s"}

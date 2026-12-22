"""Automatic renewal: opt-in, cancel, undo, and what the webhook changes."""

import json
from collections.abc import Iterator, Mapping
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.billing import get_payment_provider
from app.config import settings
from app.main import app
from app.models import PassPurchase, PassRenewal, User
from app.services.billing import PaymentProviderError, RenewalEvent, apply_renewal_event
from tests.test_polar import SECRET, order_payload, sign, subscription


@pytest.fixture(autouse=True)
def selling(monkeypatch: pytest.MonkeyPatch) -> None:
    for name, value in {
        "billing_enabled": True,
        "admin_email": "owner@example.com",
        "polar_access_token": "polar_oat_test",
        "polar_webhook_secret": SECRET,
        "polar_product_pass_30": "prod_30",
        "polar_product_pass_90": "prod_90",
        "polar_product_renew_30": "renew_30",
        "polar_product_renew_90": "renew_90",
        "app_url": "https://jobbear.test",
    }.items():
        monkeypatch.setattr(settings, name, value)


class FakeProvider:
    """Answers like Polar would, and remembers what it was asked."""

    name = "polar"

    def __init__(self) -> None:
        self.checkouts: list[dict[str, Any]] = []
        self.ended: list[str] = []
        self.down = False
        self.event: RenewalEvent | None = None

    def create_checkout(self, **kwargs: Any) -> str:
        self.checkouts.append(kwargs)
        return "https://polar.test/checkout"

    def set_renewal(self, subscription_id: str, *, enabled: bool) -> RenewalEvent:
        if self.down:
            raise PaymentProviderError("Polar did not answer.")
        assert self.event is not None
        return replace(self.event, cancel_at_period_end=not enabled, updated_at=now())

    def end_renewal(self, subscription_id: str) -> None:
        if self.down:
            raise PaymentProviderError("Polar did not answer.")
        self.ended.append(subscription_id)

    def customer_portal(self, *, user_id: int, return_url: str) -> str:
        return f"https://polar.test/portal/{user_id}"

    def parse_webhook(self, body: bytes, headers: Mapping[str, str], now: datetime) -> None:
        return None


@pytest.fixture
def polar() -> Iterator[FakeProvider]:
    provider = FakeProvider()
    app.dependency_overrides[get_payment_provider] = lambda: provider
    yield provider
    # `client` clears overrides too, but not every test here uses it.
    app.dependency_overrides.pop(get_payment_provider, None)


def now() -> datetime:
    return datetime.now(UTC)


def event(user: User, **changes: Any) -> RenewalEvent:
    base = RenewalEvent(
        subscription_id="sub_1",
        product_id="renew_30",
        user_id=user.id,
        amount=1200,
        currency="usd",
        next_charge_at=now() + timedelta(days=6),
        cancel_at_period_end=False,
        payment_failed=False,
        ended_at=None,
        updated_at=now() - timedelta(hours=1),
    )
    return replace(base, **changes)


@pytest.fixture
def renewing(db_session: Session, user: User, polar: FakeProvider) -> User:
    polar.event = event(user)
    assert apply_renewal_event(db_session, "polar", polar.event, settings) == "updated"
    return user


def count(db: Session, model: type[PassRenewal] | type[PassPurchase]) -> int:
    return db.scalar(select(func.count()).select_from(model)) or 0


# --- Turning it on ----------------------------------------------------------------------


def test_it_is_off_until_you_turn_it_on(client: TestClient, user: User) -> None:
    body = client.get("/billing").json()
    assert body["renewal"] is None
    assert body["can_auto_renew"] is True


def test_the_first_charge_waits_for_the_days_you_have(
    client: TestClient, user: User, polar: FakeProvider, db_session: Session
) -> None:
    user.pass_ends_at = now() + timedelta(days=12, hours=5)
    db_session.commit()

    response = client.post("/billing/auto-renew", json={"kind": "pass_90"})

    assert response.json() == {"url": "https://polar.test/checkout"}
    (call,) = polar.checkouts
    assert call["product_id"] == "renew_90"
    assert call["first_charge_in_days"] == 12  # rounded down: never after access ends
    assert call["success_url"] == "https://jobbear.test/settings?tab=billing&checkout=renewal"
    assert count(db_session, PassRenewal) == 0  # nothing is on until Polar says so


def test_with_no_days_left_it_charges_today(
    client: TestClient, user: User, polar: FakeProvider, db_session: Session
) -> None:
    user.trial_ends_at = now() - timedelta(days=3)
    db_session.commit()
    client.post("/billing/auto-renew", json={"kind": "pass_30"})
    assert polar.checkouts[0]["first_charge_in_days"] == 0


def test_a_second_renewal_is_refused(
    client: TestClient, renewing: User, polar: FakeProvider
) -> None:
    assert client.post("/billing/auto-renew", json={"kind": "pass_30"}).status_code == 409
    assert polar.checkouts == []


def test_not_offered_without_the_recurring_products(
    client: TestClient, user: User, polar: FakeProvider, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "polar_product_renew_90", "")
    body = client.get("/billing").json()
    assert (body["can_buy"], body["can_auto_renew"]) == (True, False)
    assert client.post("/billing/auto-renew", json={"kind": "pass_30"}).status_code == 502


# --- Turning it off and back on ---------------------------------------------------------


def test_cancel_keeps_the_days_and_can_be_undone(
    client: TestClient, renewing: User, db_session: Session
) -> None:
    before = client.get("/billing").json()
    assert before["renewal"]["state"] == "on"

    off = client.patch("/billing/auto-renew", json={"enabled": False}).json()
    assert off["renewal"]["state"] == "canceled"
    assert off["access_until"] == before["access_until"]

    on = client.patch("/billing/auto-renew", json={"enabled": True}).json()
    assert on["renewal"]["state"] == "on"


def test_if_polar_fails_it_still_says_on(
    client: TestClient, renewing: User, polar: FakeProvider
) -> None:
    polar.down = True
    assert client.patch("/billing/auto-renew", json={"enabled": False}).status_code == 502
    assert client.get("/billing").json()["renewal"]["state"] == "on"


def test_canceling_after_a_failed_charge_stops_the_retries(
    client: TestClient, renewing: User, polar: FakeProvider, db_session: Session
) -> None:
    failed = event(renewing, payment_failed=True, updated_at=now())
    apply_renewal_event(db_session, "polar", failed, settings)
    assert client.get("/billing").json()["renewal"]["state"] == "payment_failed"

    body = client.patch("/billing/auto-renew", json={"enabled": False}).json()

    assert polar.ended == ["sub_1"]
    assert body["renewal"] is None


def test_nothing_to_cancel_is_a_404(client: TestClient, user: User, polar: FakeProvider) -> None:
    assert client.patch("/billing/auto-renew", json={"enabled": False}).status_code == 404


def test_an_expired_account_can_still_cancel(
    client: TestClient, renewing: User, db_session: Session
) -> None:
    renewing.trial_ends_at = now() - timedelta(days=1)
    db_session.commit()
    assert client.patch("/billing/auto-renew", json={"enabled": False}).status_code == 200


def test_one_user_cannot_cancel_anothers(
    client: TestClient, db_session: Session, user: User, other_user: User, polar: FakeProvider
) -> None:
    apply_renewal_event(db_session, "polar", event(other_user), settings)
    assert client.patch("/billing/auto-renew", json={"enabled": False}).status_code == 404
    assert client.get("/billing").json()["renewal"] is None


def test_portal_link(client: TestClient, user: User, polar: FakeProvider) -> None:
    assert client.post("/billing/portal").json() == {"url": f"https://polar.test/portal/{user.id}"}


# --- Deleting the account ---------------------------------------------------------------


def test_deleting_the_account_ends_the_renewal_first(
    client: TestClient, renewing: User, polar: FakeProvider
) -> None:
    body = {"confirm_email": renewing.email}
    assert client.post("/account/delete", json=body).status_code == 204
    assert polar.ended == ["sub_1"]


def test_an_account_is_not_deleted_while_its_card_would_still_be_charged(
    client: TestClient, renewing: User, polar: FakeProvider
) -> None:
    polar.down = True
    body = {"confirm_email": renewing.email}
    assert client.post("/account/delete", json=body).status_code == 502
    assert client.get("/account").status_code == 200


def test_a_mistyped_email_does_not_end_the_renewal(
    client: TestClient, renewing: User, polar: FakeProvider
) -> None:
    assert client.post("/account/delete", json={"confirm_email": "no@x.test"}).status_code == 400
    assert polar.ended == []


# --- Events -----------------------------------------------------------------------------


def test_an_older_event_does_not_turn_it_back_on(db_session: Session, renewing: User) -> None:
    off = event(renewing, cancel_at_period_end=True, updated_at=now())
    late = event(renewing, updated_at=now() - timedelta(minutes=30))
    assert apply_renewal_event(db_session, "polar", off, settings) == "updated"
    assert apply_renewal_event(db_session, "polar", late, settings) == "stale"
    assert db_session.scalars(select(PassRenewal)).one().cancel_at_period_end is True


def test_after_one_ends_another_can_start(db_session: Session, renewing: User) -> None:
    second = event(renewing, subscription_id="sub_2", updated_at=now())
    assert apply_renewal_event(db_session, "polar", second, settings) == "ignored"  # still live

    ended = event(renewing, ended_at=now(), updated_at=now())
    apply_renewal_event(db_session, "polar", ended, settings)
    assert apply_renewal_event(db_session, "polar", second, settings) == "updated"
    assert count(db_session, PassRenewal) == 2


def test_events_for_unknown_products_or_users_are_ignored(db_session: Session, user: User) -> None:
    for changes in ({"product_id": "other"}, {"user_id": 999_999}, {"user_id": None}):
        assert apply_renewal_event(db_session, "polar", event(user, **changes), settings) == (
            "ignored"
        )
    assert count(db_session, PassRenewal) == 0


def test_signed_webhooks_turn_it_on_then_add_a_pass(
    anon_client: TestClient, db_session: Session, user: User
) -> None:
    """The whole path with real signatures: subscription, $0 trial order, first charge."""

    def post(payload: dict[str, Any]) -> int:
        body = json.dumps(payload).encode()
        headers = sign(body, sent_at=now())
        return anon_client.post(
            "/billing/webhooks/polar", content=body, headers=headers
        ).status_code

    customer = {"external_id": str(user.id)}
    trial = subscription(
        status="trialing", trial_end="2027-01-10T00:00:00Z", customer=customer, metadata={}
    )
    charge: dict[str, Any] = {
        "product_id": "renew_30",
        "customer": customer,
        "metadata": {},
        "subscription_id": "sub_1",
    }

    assert post({"type": "subscription.created", "data": trial}) == 202
    assert count(db_session, PassRenewal) == 1
    assert post(order_payload(id="free", total_amount=0, subscription=trial, **charge)) == 202
    assert count(db_session, PassPurchase) == 0

    active = subscription(customer=customer)
    assert post(order_payload(id="paid", subscription=active, **charge)) == 202

    purchase = db_session.scalars(select(PassPurchase)).one()
    assert (purchase.kind, purchase.automatic) == ("pass_30", True)
    db_session.refresh(user)
    assert user.pass_ends_at == user.trial_ends_at + timedelta(days=30)

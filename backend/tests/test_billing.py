"""Free plan, trial, passes and pausing (services/billing.py, api/billing.py, deps)."""

import json
from collections.abc import Mapping
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.billing import get_payment_provider
from app.config import settings
from app.main import app
from app.models import Email, PassPurchase, PassRenewal, User
from app.services.billing import (
    Buyer,
    OrderEvent,
    OrderNotRecordedError,
    PauseError,
    TrialUnavailableError,
    access_state,
    access_until,
    apply_order_event,
    has_email_access,
    pause_pass,
    resume_pass,
    start_trial,
)
from app.services.email_sync import pending_emails
from tests.test_polar import SECRET, order_payload, sign

OWNER = "owner@example.com"


@pytest.fixture(autouse=True)
def billing_on(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "billing_enabled", True)
    monkeypatch.setattr(settings, "admin_email", OWNER)
    monkeypatch.setattr(settings, "polar_access_token", "polar_oat_test")
    monkeypatch.setattr(settings, "polar_webhook_secret", SECRET)
    monkeypatch.setattr(settings, "polar_product_pass_30", "prod_30")
    monkeypatch.setattr(settings, "polar_product_pass_90", "prod_90")
    monkeypatch.setattr(settings, "polar_product_renew_30", "renew_30")
    monkeypatch.setattr(settings, "polar_product_renew_90", "renew_90")
    monkeypatch.setattr(settings, "app_url", "https://jobbear.test")


def now() -> datetime:
    return datetime.now(UTC)


def make_user(db: Session, email: str = "buyer@example.com", **fields: Any) -> User:
    user = User(email=email, **fields)
    db.add(user)
    db.commit()
    db.refresh(user)  # load trial_ends_at, which the database filled in
    return user


def paid(user: User, order_id: str = "ord_1", product: str = "prod_30") -> OrderEvent:
    return OrderEvent(
        kind="paid",
        order_id=order_id,
        product_id=product,
        user_id=user.id,
        amount=1200,
        currency="usd",
    )


def refund(order_id: str = "ord_1") -> OrderEvent:
    return OrderEvent(
        kind="refunded",
        order_id=order_id,
        product_id="prod_30",
        user_id=None,
        amount=0,
        currency="usd",
    )


def on_trial(db: Session, email: str = "buyer@example.com") -> User:
    return make_user(db, email, trial_started_at=now(), trial_ends_at=now() + timedelta(days=7))


def purchases(db: Session, user: User) -> int:
    return (
        db.scalar(
            select(func.count()).select_from(PassPurchase).where(PassPurchase.user_id == user.id)
        )
        or 0
    )


# --- Trial and access -------------------------------------------------------------------


def test_a_new_account_is_free_until_it_starts_its_trial(db_session: Session) -> None:
    user = make_user(db_session)
    assert access_state(user, settings, now()) == "free"
    assert not has_email_access(user, settings, now())

    moment = now()
    start_trial(db_session, user, settings, moment)

    assert user.trial_ends_at == moment + timedelta(days=7)
    assert access_state(user, settings, moment) == "trial"


def test_the_trial_starts_only_once(db_session: Session) -> None:
    user = make_user(db_session, trial_ends_at=now() - timedelta(days=9))
    start_trial(db_session, user, settings, now() - timedelta(days=8))
    assert access_state(user, settings, now()) == "free"
    with pytest.raises(TrialUnavailableError):
        start_trial(db_session, user, settings, now())


def test_the_owner_never_expires(db_session: Session) -> None:
    owner = make_user(db_session, OWNER, trial_ends_at=now() - timedelta(days=100))
    assert access_state(owner, settings, now()) == "unlimited"


def test_with_billing_off_everyone_is_unlimited(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "billing_enabled", False)
    user = make_user(db_session, trial_ends_at=now() - timedelta(days=100))
    assert access_state(user, settings, now()) == "unlimited"


# --- Paying -----------------------------------------------------------------------------


def test_buying_during_the_trial_adds_the_days_after_the_trial(db_session: Session) -> None:
    user = on_trial(db_session)
    trial_end = user.trial_ends_at

    assert apply_order_event(db_session, "polar", paid(user), settings, now()) == "extended"

    assert user.pass_ends_at == trial_end + timedelta(days=30)
    assert access_state(user, settings, now()) == "pass"


def test_buying_after_expiry_starts_today(db_session: Session) -> None:
    user = make_user(db_session, trial_ends_at=now() - timedelta(days=20))
    moment = now()

    apply_order_event(db_session, "polar", paid(user, product="prod_90"), settings, moment)

    assert user.pass_ends_at == moment + timedelta(days=90)


def test_buying_again_while_active_extends_from_the_current_end(db_session: Session) -> None:
    user = make_user(db_session, trial_ends_at=now() - timedelta(days=1))
    apply_order_event(db_session, "polar", paid(user, "ord_1"), settings, now())
    first_end = user.pass_ends_at
    assert first_end is not None

    apply_order_event(db_session, "polar", paid(user, "ord_2", "prod_90"), settings, now())

    assert user.pass_ends_at == first_end + timedelta(days=90)
    second = db_session.scalar(
        select(PassPurchase).where(PassPurchase.provider_order_id == "ord_2")
    )
    assert second is not None and second.starts_at == first_end


def test_the_same_order_twice_extends_once(db_session: Session) -> None:
    user = make_user(db_session)
    apply_order_event(db_session, "polar", paid(user), settings, now())
    end_after_first = user.pass_ends_at

    assert apply_order_event(db_session, "polar", paid(user), settings, now()) == "duplicate"

    assert user.pass_ends_at == end_after_first
    assert purchases(db_session, user) == 1


def test_an_order_for_another_product_is_ignored(db_session: Session) -> None:
    user = make_user(db_session)
    outcome = apply_order_event(db_session, "polar", paid(user, product="prod_x"), settings, now())
    assert outcome == "ignored"
    assert purchases(db_session, user) == 0


def test_an_order_for_an_unknown_user_is_ignored(db_session: Session) -> None:
    event = OrderEvent(
        kind="paid", order_id="o", product_id="prod_30", user_id=None, amount=1, currency="usd"
    )
    assert apply_order_event(db_session, "polar", event, settings, now()) == "ignored"


# --- Refunds ----------------------------------------------------------------------------


def test_a_refund_takes_the_pass_days_back(db_session: Session) -> None:
    user = make_user(db_session, trial_ends_at=now() - timedelta(days=1))
    apply_order_event(db_session, "polar", paid(user, "ord_1"), settings, now())
    apply_order_event(db_session, "polar", paid(user, "ord_2", "prod_90"), settings, now())
    end_with_both = user.pass_ends_at
    assert end_with_both is not None

    assert apply_order_event(db_session, "polar", refund("ord_1"), settings, now()) == "refunded"

    assert user.pass_ends_at == end_with_both - timedelta(days=30)
    assert apply_order_event(db_session, "polar", refund("ord_1"), settings, now()) == "duplicate"
    assert user.pass_ends_at == end_with_both - timedelta(days=30)


def test_a_refund_never_ends_access_in_the_past(db_session: Session) -> None:
    user = make_user(db_session, trial_ends_at=now() - timedelta(days=40))
    apply_order_event(db_session, "polar", paid(user), settings, now() - timedelta(days=25))
    moment = now()

    apply_order_event(db_session, "polar", refund(), settings, moment)

    assert user.pass_ends_at is None  # nothing paid is left
    assert access_state(user, settings, moment) == "free"


def test_refunding_a_pass_bought_during_the_trial_goes_back_to_the_trial(
    db_session: Session,
) -> None:
    # Found in the sandbox run: the pass started at the trial's end, so taking its 30 days
    # back landed exactly on the trial's end and the page said "Pass active".
    user = on_trial(db_session)
    apply_order_event(db_session, "polar", paid(user), settings, now())

    apply_order_event(db_session, "polar", refund(), settings, now())

    assert user.pass_ends_at is None
    assert access_state(user, settings, now()) == "trial"


def test_a_refund_before_its_payment_asks_for_a_retry(db_session: Session) -> None:
    with pytest.raises(OrderNotRecordedError):
        apply_order_event(db_session, "polar", refund("ord_unknown"), settings, now())


# --- Email sync -------------------------------------------------------------------------


def test_the_sync_skips_emails_of_expired_accounts_until_they_pay(db_session: Session) -> None:
    user = make_user(db_session, trial_ends_at=now() - timedelta(days=1))
    email = Email(
        user_id=user.id,
        message_id="<m@x>",
        sender="a@b.test",
        subject="Hi",
        received_at=now(),
    )
    db_session.add(email)
    db_session.commit()

    assert email not in pending_emails(db_session, now())  # stored, but not sent to the AI

    apply_order_event(db_session, "polar", paid(user), settings, now())
    assert email in pending_emails(db_session, now())


# --- Endpoints --------------------------------------------------------------------------


class FakeProvider:
    name = "polar"

    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []

    def create_checkout(self, **kwargs: Any) -> str:
        self.calls.append(kwargs)
        return "https://sandbox.polar.sh/checkout/fake"

    def parse_webhook(self, body: bytes, headers: Mapping[str, str], now: datetime) -> None:
        return None


@pytest.fixture
def fake_provider() -> FakeProvider:
    provider = FakeProvider()
    app.dependency_overrides[get_payment_provider] = lambda: provider
    return provider


def test_billing_status_shows_the_trial(client: TestClient, user: User) -> None:
    client.post("/billing/trial")
    body = client.get("/billing").json()
    assert body["enabled"] is True
    assert body["state"] == "trial"
    assert body["can_buy"] is True
    assert body["purchases"] == []


@pytest.mark.parametrize("path", ["/billing/checkout", "/billing/auto-renew"])
def test_checkout_passes_on_the_currency_and_a_public_ip(
    client: TestClient, user: User, fake_provider: FakeProvider, path: str
) -> None:
    pesos = {"kind": "pass_30", "currency": "mxn"}
    assert client.post(path, json=pesos, headers={"X-Real-IP": "189.203.0.1"}).status_code == 200
    assert client.post(path, json=pesos, headers={"X-Real-IP": "10.0.0.7"}).status_code == 200
    assert client.post(path, json={"kind": "pass_30"}).status_code == 200
    assert client.post(path, json={**pesos, "currency": "eur"}).status_code == 422

    buyers = [call["buyer"] for call in fake_provider.calls]
    assert buyers == [Buyer("mxn", "189.203.0.1"), Buyer("mxn"), Buyer("usd")]


def test_checkout_returns_the_providers_url(
    client: TestClient, user: User, fake_provider: FakeProvider
) -> None:
    response = client.post("/billing/checkout", json={"kind": "pass_90"})

    assert response.status_code == 200
    assert response.json() == {"url": "https://sandbox.polar.sh/checkout/fake"}
    (call,) = fake_provider.calls
    assert call["product_id"] == "prod_90"
    assert call["user_id"] == user.id
    assert call["success_url"] == "https://jobbear.test/settings?tab=billing&checkout=success"


def test_checkout_is_refused_when_passes_are_not_on_sale(
    client: TestClient, fake_provider: FakeProvider, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "polar_product_pass_90", "")
    assert client.post("/billing/checkout", json={"kind": "pass_90"}).status_code == 502
    assert fake_provider.calls == []


def test_a_free_account_tracks_by_hand_but_email_is_off(client: TestClient, user: User) -> None:
    assert client.get("/billing").json()["state"] == "free"
    assert client.post("/companies", json={"name": "Acme"}).status_code == 201
    assert client.patch("/preferences", json={"weekly_goal": 10}).status_code == 200
    refused = client.post("/emails/sync")
    assert refused.status_code == 402
    assert "pass" in refused.json()["detail"]


def test_starting_the_trial_over_the_api(client: TestClient, user: User) -> None:
    before = client.get("/billing").json()
    assert before["can_start_trial"] and before["trial_started_at"] is None
    started = client.post("/billing/trial")
    assert started.status_code == 200
    assert started.json()["state"] == "trial"
    assert not started.json()["can_start_trial"]
    assert client.post("/billing/trial").status_code == 409


# --- Pausing a Season Pass --------------------------------------------------------------


def season(db: Session, bought: datetime, order_id: str = "ord_1") -> User:
    user = make_user(db, trial_ends_at=bought)  # an account made that day, trial not started
    apply_order_event(db, "polar", paid(user, order_id, "prod_90"), settings, bought)
    return user


def test_a_pause_keeps_the_days_and_turns_email_off(db_session: Session) -> None:
    start = now() - timedelta(days=30)
    user = season(db_session, start)
    paused_at = start + timedelta(days=20)

    pause_pass(db_session, user, settings, paused_at)
    assert access_state(user, settings, paused_at) == "paused"
    assert not has_email_access(user, settings, paused_at)
    # Long after the original end date, the 70 days are still there.
    later = start + timedelta(days=200)
    assert access_state(user, settings, later) == "paused"

    resume_pass(db_session, user, later)
    assert user.pass_ends_at == later + timedelta(days=70)
    assert access_state(user, settings, later) == "pass"
    row = db_session.scalars(select(PassPurchase)).one()
    assert (row.starts_at, row.ends_at) == (start, user.pass_ends_at)


def test_the_sync_skips_a_paused_account(db_session: Session) -> None:
    user = season(db_session, now() - timedelta(days=1))
    email = Email(
        user_id=user.id, message_id="<p@x>", sender="a@b.test", subject="Hi", received_at=now()
    )
    db_session.add(email)
    db_session.commit()
    assert email in pending_emails(db_session, now())
    pause_pass(db_session, user, settings, now())
    assert email not in pending_emails(db_session, now())


def test_a_season_pass_pauses_twice_at_most(db_session: Session) -> None:
    user = season(db_session, now() - timedelta(days=10))
    for _ in range(2):
        pause_pass(db_session, user, settings, now())
        resume_pass(db_session, user, now())
    with pytest.raises(PauseError, match="up to twice"):
        pause_pass(db_session, user, settings, now())


def test_a_hunt_pass_cannot_pause(db_session: Session) -> None:
    user = make_user(db_session)
    apply_order_event(db_session, "polar", paid(user), settings, now())
    with pytest.raises(PauseError, match="Season"):
        pause_pass(db_session, user, settings, now())


def test_no_pause_while_the_free_days_run(db_session: Session) -> None:
    user = on_trial(db_session)
    apply_order_event(db_session, "polar", paid(user, product="prod_90"), settings, now())
    with pytest.raises(PauseError, match="free days"):
        pause_pass(db_session, user, settings, now())


def test_no_pause_while_the_pass_renews_by_itself(db_session: Session) -> None:
    user = season(db_session, now())
    db_session.add(
        PassRenewal(
            user_id=user.id,
            provider="polar",
            provider_subscription_id="sub_1",
            kind="pass_90",
            amount=2900,
            currency="usd",
            provider_updated_at=now(),
        )
    )
    db_session.commit()
    with pytest.raises(PauseError, match="automatic renewal"):
        pause_pass(db_session, user, settings, now())


def test_paying_while_paused_resumes_and_a_repeat_does_not(db_session: Session) -> None:
    start = now() - timedelta(days=30)
    user = season(db_session, start)
    pause_pass(db_session, user, settings, start + timedelta(days=10))  # 80 days kept

    # Polar repeats the first order: nothing was bought, so it stays paused.
    again = paid(user, product="prod_90")
    assert apply_order_event(db_session, "polar", again, settings, now()) == "duplicate"
    db_session.refresh(user)
    assert user.paused_at is not None

    moment = now()
    apply_order_event(db_session, "polar", paid(user, "ord_2"), settings, moment)
    assert user.paused_at is None
    assert user.pass_ends_at == moment + timedelta(days=80 + 30)


def test_refunding_a_paused_pass_ends_the_pause(db_session: Session) -> None:
    start = now() - timedelta(days=200)
    user = season(db_session, start)
    pause_pass(db_session, user, settings, start + timedelta(days=5))
    apply_order_event(db_session, "polar", refund(), settings, now())
    assert user.paused_at is None and user.pass_ends_at is None
    assert access_state(user, settings, now()) == "free"


def test_refunding_one_of_two_passes_keeps_the_pause(db_session: Session) -> None:
    start = now() - timedelta(days=200)
    user = season(db_session, start)
    apply_order_event(db_session, "polar", paid(user, "ord_2"), settings, start)
    pause_pass(db_session, user, settings, start + timedelta(days=5))  # 115 days kept
    apply_order_event(db_session, "polar", refund("ord_2"), settings, now())
    moment = now()
    resume_pass(db_session, user, moment)
    assert user.pass_ends_at == moment + timedelta(days=85)


def test_pausing_over_the_api(client: TestClient, user: User, db_session: Session) -> None:
    assert client.patch("/billing/pause", json={"paused": True}).status_code == 409
    apply_order_event(db_session, "polar", paid(user, product="prod_90"), settings, now())
    status = client.get("/billing").json()
    assert status["can_pause"] and status["pauses_left"] == 2

    paused = client.patch("/billing/pause", json={"paused": True}).json()
    assert paused["state"] == "paused" and paused["pauses_left"] == 1
    assert client.post("/emails/sync").status_code == 402
    assert client.post("/companies", json={"name": "Acme"}).status_code == 201
    assert client.post("/billing/auto-renew", json={"kind": "pass_90"}).status_code == 409
    assert client.patch("/billing/pause", json={"paused": False}).json()["state"] == "pass"


# --- The real webhook, signed like Polar signs it ----------------------------------------


def post_webhook(client: TestClient, payload: dict[str, Any], **sign_args: Any) -> int:
    body = json.dumps(payload).encode()
    headers = sign(body, sent_at=now(), **sign_args)
    return client.post("/billing/webhooks/polar", content=body, headers=headers).status_code


def test_signed_webhook_extends_the_pass_once(anon_client: TestClient, db_session: Session) -> None:
    user = make_user(db_session)
    payload = order_payload(customer={"external_id": str(user.id)}, metadata={})

    assert post_webhook(anon_client, payload) == 202
    assert post_webhook(anon_client, payload, msg_id="msg_retry") == 202  # Polar retried

    db_session.refresh(user)
    assert user.pass_ends_at is not None
    assert purchases(db_session, user) == 1


def test_forged_webhook_is_refused(anon_client: TestClient, db_session: Session) -> None:
    user = make_user(db_session)
    payload = order_payload(customer={"external_id": str(user.id)})

    assert post_webhook(anon_client, payload, key=b"attacker") == 403
    assert purchases(db_session, user) == 0


def test_webhook_for_a_refund_not_seen_yet_is_retried(anon_client: TestClient) -> None:
    payload = order_payload("order.refunded", id="ord_later", status="refunded")
    assert post_webhook(anon_client, payload) == 409


def test_webhook_types_we_ignore_are_acknowledged(anon_client: TestClient) -> None:
    assert post_webhook(anon_client, order_payload("order.created")) == 202


def test_access_until_is_the_later_of_trial_and_pass(db_session: Session) -> None:
    user = make_user(db_session)
    assert access_until(user) == user.trial_ends_at
    user.pass_ends_at = user.trial_ends_at - timedelta(days=1)
    assert access_until(user) == user.trial_ends_at

"""The founding price: the first 50 buyers get a discount on their first pass."""

from dataclasses import replace
from typing import Any

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import PassPurchase, User
from app.services import billing
from app.services.billing import Buyer, PassKind, apply_order_event, billing_status, start_checkout
from tests.test_billing import FakeProvider, billing_on, make_user, now, paid, refund

__all__ = ["billing_on"]  # the autouse fixture that puts passes on sale


@pytest.fixture(autouse=True)
def founding_on(billing_on: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "polar_discount_founding_30", "disc_30")
    monkeypatch.setattr(settings, "polar_discount_founding_90", "disc_90")


def discount_at_checkout(db: Session, user: User, kind: PassKind = PassKind.PASS_30) -> Any:
    provider: Any = FakeProvider()
    start_checkout(db, provider, user, kind, settings, Buyer())
    return provider.calls[0]["discount_id"]


def buy(db: Session, user: User, order_id: str = "ord_1", discount: str | None = "disc_30") -> None:
    apply_order_event(
        db, "polar", replace(paid(user, order_id), discount_id=discount), settings, now()
    )


@pytest.mark.parametrize(
    ("kind", "discount"), [(PassKind.PASS_30, "disc_30"), (PassKind.PASS_90, "disc_90")]
)
def test_a_first_pass_gets_the_discount_for_that_pass(
    db_session: Session, kind: PassKind, discount: str
) -> None:
    user = make_user(db_session)
    assert billing_status(db_session, user, settings, now()).founding_price
    assert discount_at_checkout(db_session, user, kind) == discount


def test_the_second_pass_is_full_price(db_session: Session) -> None:
    user = make_user(db_session)
    buy(db_session, user)
    assert not billing_status(db_session, user, settings, now()).founding_price
    assert discount_at_checkout(db_session, user, PassKind.PASS_90) is None


def test_someone_who_already_paid_full_price_is_not_a_first_buyer(db_session: Session) -> None:
    user = make_user(db_session)
    buy(db_session, user, discount=None)
    assert discount_at_checkout(db_session, user) is None


def test_a_refund_gives_the_founding_price_back(db_session: Session) -> None:
    user = make_user(db_session)
    buy(db_session, user)
    apply_order_event(db_session, "polar", refund(), settings, now())
    assert discount_at_checkout(db_session, user) == "disc_30"


def test_the_purchase_remembers_it_was_a_founding_one(db_session: Session) -> None:
    user = make_user(db_session)
    buy(db_session, user)
    buy(db_session, user, "ord_2", discount="someone_elses_discount")
    rows = db_session.scalars(select(PassPurchase))
    flags = {row.provider_order_id: row.founding for row in rows}
    assert flags == {"ord_1": True, "ord_2": False}


def test_it_ends_when_every_spot_is_sold(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(billing, "FOUNDING_SPOTS", 2)
    first, second, third = (make_user(db_session, f"{n}@example.com") for n in "abc")
    buy(db_session, first, "ord_1")
    buy(db_session, third, "ord_full", discount=None)  # full price takes no spot
    assert discount_at_checkout(db_session, second) == "disc_30"

    buy(db_session, second, "ord_2")
    late = make_user(db_session, "late@example.com")
    assert discount_at_checkout(db_session, late) is None

    # A refunded founding pass frees its spot.
    apply_order_event(db_session, "polar", refund("ord_1"), settings, now())
    assert discount_at_checkout(db_session, late) == "disc_30"


def test_without_the_discounts_there_is_no_founding_price(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "polar_discount_founding_90", "")
    user = make_user(db_session)
    assert not billing_status(db_session, user, settings, now()).founding_price
    assert discount_at_checkout(db_session, user) is None

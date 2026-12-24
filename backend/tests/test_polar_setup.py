"""The Polar setup script: creates what's missing, once."""

import argparse
import json
from typing import Any

import httpx
import pytest

from app.config import Settings
from app.scripts.polar_setup import (
    WEBHOOK_EVENTS,
    PolarAdmin,
    PolarSetupError,
    founding_plans,
    plans,
    price,
    run,
)

URL = "https://api.test/billing/webhooks/polar"


class FakePolar:
    def __init__(self) -> None:
        self.products: list[dict[str, Any]] = []
        self.endpoints: list[dict[str, Any]] = []
        self.discounts: list[dict[str, Any]] = []
        self.writes = 0

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        store = (
            self.products
            if "products" in path
            else self.discounts
            if "discounts" in path
            else self.endpoints
        )
        if request.method == "GET":
            return httpx.Response(200, json={"items": store})
        self.writes += 1
        body = json.loads(request.content)
        if request.method == "PATCH":
            item = next(i for i in store if path.endswith(i["id"]))
            item.update(body)
            return httpx.Response(200, json=item)
        item = {"id": f"id_{self.writes}", "secret": "whsec_new", **body}
        store.append(item)
        return httpx.Response(201, json=item)


USD = ({"usd": 1200}, {"usd": 2900})
BOTH = ({"usd": 1200, "mxn": 19900}, {"usd": 2900, "mxn": 49900})
FOUNDING = ({"usd": 900, "mxn": 14900}, {"usd": 1900, "mxn": 32900})


def go(
    polar: Any,
    apply: bool,
    url: str = URL,
    prices: Any = USD,
    founding: Any = ({}, {}),
    **config: Any,
) -> list[str]:
    cfg = Settings(_env_file=None, polar_access_token="t", **config)
    client = httpx.Client(transport=httpx.MockTransport(polar))
    wanted = plans(cfg, *prices)
    discounts = founding_plans(cfg, wanted, *founding)
    return run(PolarAdmin(cfg, client), wanted, url, apply, discounts)


def test_a_dry_run_writes_nothing() -> None:
    polar = FakePolar()
    assert go(polar, apply=False) == []
    assert polar.writes == 0


def test_it_creates_four_products_and_the_webhook_only_once() -> None:
    polar = FakePolar()
    first = go(polar, apply=True)
    assert len(first) == 5 and first[-1] == "POLAR_WEBHOOK_SECRET=whsec_new"
    one_time, _, monthly, season = polar.products
    assert "recurring_interval" not in one_time
    assert (monthly["recurring_interval"], monthly["recurring_interval_count"]) == ("day", 30)
    assert season["prices"][0]["price_amount"] == 2900

    writes = polar.writes
    assert go(polar, apply=True) == first[:4]  # found again by their tag
    assert polar.writes == writes


def test_products_already_in_env_are_kept() -> None:
    polar = FakePolar()
    polar.products = [{"id": "mine"}, {"id": "mine2"}]
    lines = go(polar, True, "", polar_product_pass_30="mine", polar_product_pass_90="mine2")
    assert lines[:2] == ["POLAR_PRODUCT_PASS_30=mine", "POLAR_PRODUCT_PASS_90=mine2"]
    assert len(polar.products) == 4


def test_a_product_id_from_another_polar_stops_the_script() -> None:
    with pytest.raises(PolarSetupError, match="POLAR_PRODUCT_PASS_30"):
        go(FakePolar(), True, polar_product_pass_30="from-the-sandbox")


def test_pesos_are_added_and_the_dollar_price_is_kept() -> None:
    polar = FakePolar()
    go(polar, apply=True)
    for number, product in enumerate(polar.products):
        product["prices"][0]["id"] = f"usd_{number}"

    go(polar, apply=False, prices=BOTH)
    assert all(len(p["prices"]) == 1 for p in polar.products)

    go(polar, apply=True, prices=BOTH)
    # Polar archives a price that isn't in the list, so the old one must be named.
    assert polar.products[0]["prices"] == [
        {"id": "usd_0"},
        {"amount_type": "fixed", "price_amount": 19900, "price_currency": "mxn"},
    ]
    assert [p["prices"][1]["price_amount"] for p in polar.products] == [19900, 49900, 19900, 49900]


def test_a_founding_discount_without_pesos_is_replaced_not_edited() -> None:
    polar = FakePolar()
    old = {"id": "old", "amounts": {"usd": 300}, "redemptions_count": 1}
    polar.discounts.append(dict(old))
    config = {"polar_discount_founding_30": "old", "prices": BOTH, "founding": FOUNDING}

    lines = go(polar, True, "", **config)

    assert polar.discounts[0] == old
    hunt, season = polar.discounts[1:]
    assert (hunt["amounts"], season["amounts"]) == (
        {"usd": 300, "mxn": 5000},
        {"usd": 1000, "mxn": 17000},
    )
    assert hunt["products"] == [polar.products[0]["id"]]
    assert lines[4] == f"POLAR_DISCOUNT_FOUNDING_30={hunt['id']}"

    writes = polar.writes
    assert go(polar, True, "", **config) == lines
    assert polar.writes == writes


def test_founding_prices_must_cover_every_currency_and_be_lower() -> None:
    with pytest.raises(PolarSetupError, match="every currency"):
        go(FakePolar(), True, prices=BOTH, founding=({"usd": 900}, FOUNDING[1]))
    with pytest.raises(PolarSetupError, match="lower"):
        go(FakePolar(), True, prices=BOTH, founding=BOTH)


def test_an_older_webhook_gets_the_missing_events() -> None:
    polar = FakePolar()
    polar.endpoints.append({"id": "wh", "url": URL, "events": ["order.paid"]})
    go(polar, apply=True)
    assert set(polar.endpoints[0]["events"]) == set(WEBHOOK_EVENTS)


def test_a_refusal_says_why() -> None:
    with pytest.raises(PolarSetupError, match="insufficient_scope"):
        go(lambda _request: httpx.Response(403, text="insufficient_scope"), apply=True)


def test_prices_are_exact() -> None:
    assert (price("usd=12"), price("mxn=199.10")) == (("usd", 1200), ("mxn", 19910))
    for bad in ("12", "eur=12", "usd=free", "usd=0.1", "usd=1.234", "usd=nan"):
        with pytest.raises(argparse.ArgumentTypeError):
            price(bad)

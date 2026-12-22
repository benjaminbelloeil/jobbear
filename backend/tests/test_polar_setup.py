"""The Polar setup script: creates what's missing, once."""

import argparse
import json
from typing import Any

import httpx
import pytest

from app.config import Settings
from app.scripts.polar_setup import WEBHOOK_EVENTS, PolarAdmin, PolarSetupError, dollars, plans, run

URL = "https://api.test/billing/webhooks/polar"


class FakePolar:
    def __init__(self) -> None:
        self.products: list[dict[str, Any]] = []
        self.endpoints: list[dict[str, Any]] = []
        self.writes = 0

    def __call__(self, request: httpx.Request) -> httpx.Response:
        store = self.products if "products" in request.url.path else self.endpoints
        if request.method == "GET":
            return httpx.Response(200, json={"items": store})
        self.writes += 1
        body = json.loads(request.content)
        if request.method == "PATCH":
            store[0].update(body)
            return httpx.Response(200, json=store[0])
        item = {"id": f"id_{self.writes}", "secret": "whsec_new", **body}
        store.append(item)
        return httpx.Response(201, json=item)


def go(polar: Any, apply: bool, url: str = URL, **config: Any) -> list[str]:
    cfg = Settings(_env_file=None, polar_access_token="t", **config)
    client = httpx.Client(transport=httpx.MockTransport(polar))
    return run(PolarAdmin(cfg, client), plans(cfg, 1200, 2900), url, apply)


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
    lines = go(polar, True, "", polar_product_pass_30="mine", polar_product_pass_90="mine2")
    assert lines[:2] == ["POLAR_PRODUCT_PASS_30=mine", "POLAR_PRODUCT_PASS_90=mine2"]
    assert len(polar.products) == 2


def test_an_older_webhook_gets_the_missing_events() -> None:
    polar = FakePolar()
    polar.endpoints.append({"id": "wh", "url": URL, "events": ["order.paid"]})
    go(polar, apply=True)
    assert set(polar.endpoints[0]["events"]) == set(WEBHOOK_EVENTS)


def test_a_refusal_says_why() -> None:
    with pytest.raises(PolarSetupError, match="insufficient_scope"):
        go(lambda _request: httpx.Response(403, text="insufficient_scope"), apply=True)


def test_prices_are_exact() -> None:
    assert (dollars("12"), dollars("12.10")) == (1200, 1210)
    for bad in ("free", "0.1", "1.234", "nan"):
        with pytest.raises(argparse.ArgumentTypeError):
            dollars(bad)

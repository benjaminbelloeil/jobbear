"""Set Polar up for JobBear: products, prices, founding discounts, webhook. Safe to run again.

Usage:
    cd backend && uv run python -m app.scripts.polar_setup \\
        --price-30 usd=12 mxn=199 --price-90 usd=29 mxn=499 \\
        --founding-30 usd=9 mxn=149 --founding-90 usd=19 mxn=329
    ... --apply                                    # create what's missing
    ... --apply --webhook-url https://api.jobbear.org/billing/webhooks/polar

Without --apply it only says what it would do. It works on the Polar that .env points at
(POLAR_SERVER and POLAR_ACCESS_TOKEN), so run it for the sandbox first, then once more with
the production token.

The token needs these scopes. The first three are what the app itself uses:
    checkouts:write, subscriptions:write, customer_sessions:write,
    products:read, products:write, webhooks:read, webhooks:write,
    discounts:read, discounts:write (only for --founding-30 and --founding-90)

What already exists is reused: products named in .env, products this script made before (it
tags them), and a webhook with the same URL. A product without a price in one of the currencies
gets it added; a price that's there but different is only reported, never changed. Polar locks a
discount once somebody has used it, so when a founding discount doesn't cover every currency a
new one is made and its id printed; the old one stays. It prints the .env lines to copy, including
the webhook secret, to your terminal only; it never edits a file.
"""

import argparse
import sys
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Any, get_args

import httpx

from app.config import Settings, settings
from app.integrations.polar import API_URLS, API_VERSION, TIMEOUT_SECONDS
from app.schemas.billing import PassCurrency

Prices = dict[str, int]  # currency -> the smallest unit (cents, centavos)

TAG = "jobbear"  # metadata key on products we create, so a second run finds them
WEBHOOK_EVENTS = [
    "order.paid",
    "order.refunded",
    "subscription.created",
    "subscription.updated",
    "subscription.revoked",
]


class PolarSetupError(Exception):
    """Polar refused a call; the message says which and why."""


@dataclass(frozen=True)
class ProductPlan:
    env: str  # the .env variable that holds its id
    name: str
    days: int
    recurring: bool
    prices: Prices
    current_id: str


@dataclass(frozen=True)
class DiscountPlan:
    env: str
    name: str
    product_env: str  # the only product it works on
    amounts: Prices  # how much comes off, not the price that's left
    current_id: str


def plans(config: Settings, prices_30: Prices, prices_90: Prices) -> list[ProductPlan]:
    return [
        ProductPlan(
            "POLAR_PRODUCT_PASS_30", "Hunt Pass", 30, False, prices_30, config.polar_product_pass_30
        ),
        ProductPlan(
            "POLAR_PRODUCT_PASS_90",
            "Season Pass",
            90,
            False,
            prices_90,
            config.polar_product_pass_90,
        ),
        ProductPlan(
            "POLAR_PRODUCT_RENEW_30",
            "Hunt Pass, renews every 30 days",
            30,
            True,
            prices_30,
            config.polar_product_renew_30,
        ),
        ProductPlan(
            "POLAR_PRODUCT_RENEW_90",
            "Season Pass, renews every 90 days",
            90,
            True,
            prices_90,
            config.polar_product_renew_90,
        ),
    ]


def founding_plans(
    config: Settings, products: list[ProductPlan], founding_30: Prices, founding_90: Prices
) -> list[DiscountPlan]:
    """The two founding discounts, or none unless both have a price in every currency."""
    if not founding_30 and not founding_90:
        return []
    result = []
    for product, founding, env, current_id in (
        (
            products[0],
            founding_30,
            "POLAR_DISCOUNT_FOUNDING_30",
            config.polar_discount_founding_30,
        ),
        (
            products[1],
            founding_90,
            "POLAR_DISCOUNT_FOUNDING_90",
            config.polar_discount_founding_90,
        ),
    ):
        if set(founding) != set(product.prices):
            raise PolarSetupError(f"{product.name}: give a founding price in every currency.")
        amounts = {code: price - founding[code] for code, price in product.prices.items()}
        if min(amounts.values()) <= 0:
            raise PolarSetupError(f"{product.name}: the founding price isn't lower.")
        result.append(
            DiscountPlan(env, f"Founding price, {product.name}", product.env, amounts, current_id)
        )
    return result


def new_price(currency: str, amount: int) -> dict[str, Any]:
    return {"amount_type": "fixed", "price_amount": amount, "price_currency": currency}


def show(prices: Prices) -> str:
    return ", ".join(f"{amount / 100:.2f} {code.upper()}" for code, amount in prices.items())


def product_body(plan: ProductPlan) -> dict[str, Any]:
    body: dict[str, Any] = {
        "name": plan.name,
        "description": f"{plan.days} days of hosted JobBear.",
        "prices": [new_price(code, amount) for code, amount in plan.prices.items()],
        "metadata": {TAG: plan.env},
    }
    if plan.recurring:
        body["recurring_interval"] = "day"
        body["recurring_interval_count"] = plan.days
    return body


class PolarAdmin:
    def __init__(self, config: Settings, client: httpx.Client | None = None) -> None:
        self._client = client or httpx.Client()
        self._base = API_URLS[config.polar_server]
        self._headers = {
            "Authorization": f"Bearer {config.polar_access_token}",
            "Polar-Version": API_VERSION,
        }

    def call(self, method: str, path: str, **kwargs: Any) -> dict[str, Any]:
        try:
            response = self._client.request(
                method,
                f"{self._base}{path}",
                headers=self._headers,
                timeout=TIMEOUT_SECONDS,
                **kwargs,
            )
        except httpx.HTTPError as e:
            raise PolarSetupError(f"Polar did not answer {method} {path}.") from e
        if response.status_code >= 400:
            raise PolarSetupError(f"{method} {path}: {response.status_code} {response.text[:300]}")
        answer: dict[str, Any] = response.json()
        return answer

    def items(self, path: str, **params: Any) -> list[dict[str, Any]]:
        answer = self.call("GET", path, params={"limit": 100, **params})
        items: list[dict[str, Any]] = answer.get("items", [])
        return items


def add_missing_prices(
    admin: PolarAdmin, plan: ProductPlan, product: dict[str, Any], apply: bool
) -> None:
    """Give an existing product a price in each currency it lacks."""
    current = [p for p in product.get("prices", []) if not p.get("is_archived")]
    have = {p.get("price_currency"): p.get("price_amount") for p in current}
    for code, amount in plan.prices.items():
        if code in have and have[code] != amount:
            print(f"  differs  {plan.name}: Polar has {have[code]} {code}, you asked for {amount}")
    missing = {code: amount for code, amount in plan.prices.items() if code not in have}
    if not missing:
        print(f"  exists   {plan.name}")
    elif apply:
        # Polar archives every price left out of this list, so the current ones go first.
        kept = [{"id": p["id"]} for p in current]
        added = [new_price(code, amount) for code, amount in missing.items()]
        admin.call("PATCH", f"/v1/products/{product['id']}", json={"prices": kept + added})
        print(f"  updated  {plan.name}, now also {show(missing)}")
    else:
        print(f"  update   {plan.name}, has no {show(missing)}")


def set_up_discounts(
    admin: PolarAdmin, wanted: list[DiscountPlan], product_ids: dict[str, str], apply: bool
) -> list[str]:
    """Make the founding discounts that are missing or don't cover every currency."""
    if not wanted:
        return []
    lines: list[str] = []
    existing = admin.items("/v1/discounts/")
    for plan in wanted:
        found = next(
            (
                d
                for d in existing
                if (d["id"] == plan.current_id or (d.get("metadata") or {}).get(TAG) == plan.env)
                and d.get("amounts") == plan.amounts
            ),
            None,
        )
        if found:
            print(f"  exists   {plan.name}")
            lines.append(f"{plan.env}={found['id']}")
        elif apply:
            created = admin.call(
                "POST",
                "/v1/discounts/",
                json={
                    "name": plan.name,
                    "type": "fixed",
                    "duration": "once",
                    "amounts": plan.amounts,
                    "products": [product_ids[plan.product_env]],
                    "metadata": {TAG: plan.env},
                },
            )
            print(f"  created  {plan.name}, {show(plan.amounts)} off")
            lines.append(f"{plan.env}={created['id']}")
        else:
            print(f"  missing  {plan.name}, {show(plan.amounts)} off")
    return lines


def run(
    admin: PolarAdmin,
    wanted: list[ProductPlan],
    webhook_url: str,
    apply: bool,
    discounts: list[DiscountPlan] | None = None,
) -> list[str]:
    """Create what's missing and return the .env lines to copy."""
    lines: list[str] = []
    products = admin.items("/v1/products/", is_archived=False)
    by_id = {product["id"]: product for product in products}
    made_before = {(p.get("metadata") or {}).get(TAG): p for p in products}
    product_ids: dict[str, str] = {}
    for plan in wanted:
        found = by_id.get(plan.current_id) if plan.current_id else made_before.get(plan.env)
        if plan.current_id and found is None:
            raise PolarSetupError(f"{plan.env} in .env isn't a product in this Polar.")
        if found:
            add_missing_prices(admin, plan, found, apply)
            product_ids[plan.env] = found["id"]
            lines.append(f"{plan.env}={found['id']}")
        elif apply:
            created = admin.call("POST", "/v1/products/", json=product_body(plan))
            print(f"  created  {plan.name}, {show(plan.prices)}")
            product_ids[plan.env] = created["id"]
            lines.append(f"{plan.env}={created['id']}")
        else:
            print(f"  missing  {plan.name}, {show(plan.prices)}")

    lines += set_up_discounts(admin, discounts or [], product_ids, apply)

    if webhook_url:
        existing = next(
            (e for e in admin.items("/v1/webhooks/endpoints") if e.get("url") == webhook_url), None
        )
        if existing is None and apply:
            endpoint = admin.call(
                "POST",
                "/v1/webhooks/endpoints",
                json={
                    "url": webhook_url,
                    "name": "JobBear",
                    "format": "raw",
                    "api_version": API_VERSION,
                    "events": WEBHOOK_EVENTS,
                },
            )
            print(f"  created  webhook to {webhook_url}")
            lines.append(f"POLAR_WEBHOOK_SECRET={endpoint['secret']}")
        elif existing is None:
            print(f"  missing  webhook to {webhook_url}")
        elif absent := [e for e in WEBHOOK_EVENTS if e not in existing.get("events", [])]:
            if apply:
                admin.call(
                    "PATCH",
                    f"/v1/webhooks/endpoints/{existing['id']}",
                    json={"events": sorted({*existing.get("events", []), *WEBHOOK_EVENTS})},
                )
                print(f"  updated  webhook, now also sends {', '.join(absent)}")
            else:
                print(f"  update   webhook, doesn't send {', '.join(absent)}")
        else:
            print("  exists   webhook")
    return lines


def cents(value: str) -> int:
    """'12' or '12.50' -> 1200 or 1250. Decimal, because floats can't hold 12.10 exactly."""
    try:
        amount = Decimal(value) * 100
    except InvalidOperation as e:
        raise argparse.ArgumentTypeError(f"{value!r} is not a price") from e
    if not amount.is_finite() or amount != amount.to_integral_value() or amount < 50:
        raise argparse.ArgumentTypeError("a price is at least 0.50 with at most two decimals")
    return int(amount)


def price(value: str) -> tuple[str, int]:
    """'mxn=199' -> ("mxn", 19900)."""
    code, _, amount = value.partition("=")
    if code not in get_args(PassCurrency):
        raise argparse.ArgumentTypeError(f"{value!r}: write it like usd=12 or mxn=199")
    return code, cents(amount)


def main() -> int:
    parser = argparse.ArgumentParser(description="Create JobBear's products and webhook in Polar.")
    for option in ("--price-30", "--price-90", "--founding-30", "--founding-90"):
        parser.add_argument(
            option,
            type=price,
            nargs="+",
            default=[],
            required=option.startswith("--price"),
            metavar="CURRENCY=PRICE",
        )
    parser.add_argument("--webhook-url", default="", help="your API's /billing/webhooks/polar")
    parser.add_argument("--apply", action="store_true", help="create what's missing")
    args = parser.parse_args()

    if not settings.polar_access_token:
        print("POLAR_ACCESS_TOKEN is empty in .env.", file=sys.stderr)
        return 1
    print(f"Polar {settings.polar_server}:")
    wanted = plans(settings, dict(args.price_30), dict(args.price_90))
    try:
        lines = run(
            PolarAdmin(settings),
            wanted,
            args.webhook_url,
            args.apply,
            founding_plans(settings, wanted, dict(args.founding_30), dict(args.founding_90)),
        )
    except PolarSetupError as e:
        print(f"Stopped: {e}", file=sys.stderr)
        return 1
    if args.apply:
        print("\nCopy these into .env (or Railway's variables):\n")
        print("\n".join(lines))
    else:
        print("\nNothing was changed. Add --apply to create what's missing.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

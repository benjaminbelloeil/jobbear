"""Set Polar up for JobBear: the four products and the webhook. Safe to run again.

Usage:
    cd backend && uv run python -m app.scripts.polar_setup --price-30 12 --price-90 29
    ... --apply                                    # create what's missing
    ... --apply --webhook-url https://api.jobbear.org/billing/webhooks/polar

Without --apply it only says what it would do. It works on the Polar that .env points at
(POLAR_SERVER and POLAR_ACCESS_TOKEN), so run it for the sandbox first, then once more with
the production token.

The token needs these scopes. The first three are what the app itself uses:
    checkouts:write, subscriptions:write, customer_sessions:write,
    products:read, products:write, webhooks:read, webhooks:write

What already exists is left alone: products named in .env, products this script made before
(it tags them), and a webhook with the same URL. It prints the .env lines to copy, including
the webhook secret, to your terminal only; it never edits a file.
"""

import argparse
import sys
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Any

import httpx

from app.config import Settings, settings
from app.integrations.polar import API_URLS, API_VERSION, TIMEOUT_SECONDS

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
    cents: int
    current_id: str


def plans(config: Settings, cents_30: int, cents_90: int) -> list[ProductPlan]:
    return [
        ProductPlan(
            "POLAR_PRODUCT_PASS_30", "Hunt Pass", 30, False, cents_30, config.polar_product_pass_30
        ),
        ProductPlan(
            "POLAR_PRODUCT_PASS_90",
            "Season Pass",
            90,
            False,
            cents_90,
            config.polar_product_pass_90,
        ),
        ProductPlan(
            "POLAR_PRODUCT_RENEW_30",
            "Hunt Pass, renews every 30 days",
            30,
            True,
            cents_30,
            config.polar_product_renew_30,
        ),
        ProductPlan(
            "POLAR_PRODUCT_RENEW_90",
            "Season Pass, renews every 90 days",
            90,
            True,
            cents_90,
            config.polar_product_renew_90,
        ),
    ]


def product_body(plan: ProductPlan) -> dict[str, Any]:
    body: dict[str, Any] = {
        "name": plan.name,
        "description": f"{plan.days} days of hosted JobBear.",
        "prices": [{"amount_type": "fixed", "price_amount": plan.cents, "price_currency": "usd"}],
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


def run(admin: PolarAdmin, wanted: list[ProductPlan], webhook_url: str, apply: bool) -> list[str]:
    """Create what's missing and return the .env lines to copy."""
    lines: list[str] = []
    made_before = {
        (product.get("metadata") or {}).get(TAG): product["id"]
        for product in admin.items("/v1/products/", is_archived=False)
    }
    for plan in wanted:
        found = plan.current_id or made_before.get(plan.env)
        if found:
            print(f"  exists   {plan.name}")
            lines.append(f"{plan.env}={found}")
        elif apply:
            created = admin.call("POST", "/v1/products/", json=product_body(plan))
            print(f"  created  {plan.name}, ${plan.cents / 100:.2f}")
            lines.append(f"{plan.env}={created['id']}")
        else:
            print(f"  missing  {plan.name}, ${plan.cents / 100:.2f}")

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


def dollars(value: str) -> int:
    """'12' or '12.50' -> cents. Decimal, because floats can't hold 12.10 exactly."""
    try:
        cents = Decimal(value) * 100
    except InvalidOperation as e:
        raise argparse.ArgumentTypeError(f"{value!r} is not a price") from e
    if not cents.is_finite() or cents != cents.to_integral_value() or cents < 50:
        raise argparse.ArgumentTypeError("a price is at least 0.50 with at most two decimals")
    return int(cents)


def main() -> int:
    parser = argparse.ArgumentParser(description="Create JobBear's products and webhook in Polar.")
    parser.add_argument("--price-30", type=dollars, required=True, metavar="USD")
    parser.add_argument("--price-90", type=dollars, required=True, metavar="USD")
    parser.add_argument("--webhook-url", default="", help="your API's /billing/webhooks/polar")
    parser.add_argument("--apply", action="store_true", help="create what's missing")
    args = parser.parse_args()

    if not settings.polar_access_token:
        print("POLAR_ACCESS_TOKEN is empty in .env.", file=sys.stderr)
        return 1
    print(f"Polar {settings.polar_server}:")
    try:
        lines = run(
            PolarAdmin(settings),
            plans(settings, args.price_30, args.price_90),
            args.webhook_url,
            args.apply,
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

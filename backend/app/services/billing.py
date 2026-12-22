"""Hosted passes: the 7-day trial, paid passes, and who may write (6.8f).

The model, in plain words:

- A pass is a one-time payment for 30 or 90 days. No subscription, nothing renews.
- Every account starts with a 7-day trial, set by the database when the row is created
  (`users.trial_ends_at`). No card, nothing at the payment provider.
- `users.pass_ends_at` is where the paid days end. Buying adds the pass's days on top of
  whatever access is left (trial or pass), so renewing early never loses a day.
- Access lasts until the later of the two. After that the account is read-only: the user
  can still sign in, read everything and delete their data, but not add, edit or sync
  (`api.deps.require_active_access`). Forwarded email is still stored, just not sent to
  the AI until access is back (`access_clause`, used by the email sync).
- All of this only applies with BILLING_ENABLED. Off (self-hosting, development), every
  account has access forever. The owner (ADMIN_EMAIL) always has access.

The payment provider sits behind `PaymentProvider`. Polar implements it today
(integrations/polar.py); this file never sees a Polar URL or JSON field.
"""

import logging
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import StrEnum
from typing import Literal, Protocol

from sqlalchemy import ColumnElement, func, or_, select, true
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.config import Settings
from app.models import PassPurchase, User
from app.schemas.billing import AccessState, BillingRead, PassPurchaseRead
from app.services.magic_link import owner_email

logger = logging.getLogger(__name__)

TRIAL_DAYS = 7  # also in the users.trial_ends_at server default and its migration


class PassKind(StrEnum):
    PASS_30 = "pass_30"
    PASS_90 = "pass_90"


PASS_DAYS = {PassKind.PASS_30: 30, PassKind.PASS_90: 90}


# --- The provider interface -------------------------------------------------------------


@dataclass(frozen=True)
class OrderEvent:
    """What a payment webhook means for us, whatever provider sent it."""

    kind: Literal["paid", "refunded"]
    order_id: str
    product_id: str
    user_id: int | None
    amount: int  # smallest currency unit (cents)
    currency: str


class PaymentProviderError(Exception):
    """The provider failed or refused a call (network, bad token, unknown product)."""


class InvalidWebhookError(Exception):
    """A webhook whose signature, timestamp or shape is wrong: not from the provider."""


class OrderNotRecordedError(Exception):
    """A refund for an order we haven't recorded yet. Webhooks may arrive out of order;
    the endpoint answers non-2xx so the provider retries after the payment has landed."""


class PaymentProvider(Protocol):
    name: str

    def create_checkout(
        self, *, product_id: str, user_id: int, email: str, success_url: str
    ) -> str: ...

    def parse_webhook(
        self, body: bytes, headers: Mapping[str, str], now: datetime
    ) -> OrderEvent | None: ...


# --- Access -----------------------------------------------------------------------------


def access_until(user: User) -> datetime:
    """When this account's trial or passes run out, whichever is later."""
    if user.pass_ends_at is None:
        return user.trial_ends_at
    return max(user.trial_ends_at, user.pass_ends_at)


def is_hosted(settings: Settings) -> bool:
    """Is this server run for other people, rather than by its only user?

    Selling passes says so, and so do personal forwarding addresses: a single-user copy
    leaves INBOUND_EMAIL_DOMAIN empty. Not `billing_enabled` alone, or a hosted server
    that isn't selling yet would show its users the self-hosting instructions.
    """
    return settings.billing_enabled or bool(settings.inbound_email_domain)


def is_operator(user: User, settings: Settings) -> bool:
    """Does this account run the server? On a single-user copy, everyone who signs in does."""
    return not is_hosted(settings) or user.email == owner_email(settings)


def access_state(user: User, settings: Settings, now: datetime) -> AccessState:
    if not settings.billing_enabled or user.email == owner_email(settings):
        return "unlimited"
    if user.pass_ends_at is not None and user.pass_ends_at > now:
        return "pass"
    if user.trial_ends_at > now:
        return "trial"
    return "expired"


def has_access(user: User, settings: Settings, now: datetime) -> bool:
    """May this account add, edit and sync right now?"""
    return access_state(user, settings, now) != "expired"


def access_clause(settings: Settings, now: datetime) -> ColumnElement[bool]:
    """`has_access` as SQL on `users`, for queries over many accounts (the email sync).

    Postgres `greatest()` skips NULLs, so an account with no pass compares its trial only.
    """
    if not settings.billing_enabled:
        return true()
    return or_(
        User.email == owner_email(settings),
        func.greatest(User.trial_ends_at, User.pass_ends_at) > now,
    )


# --- Checkout ---------------------------------------------------------------------------


def product_id_for(kind: PassKind, settings: Settings) -> str:
    return {
        PassKind.PASS_30: settings.polar_product_pass_30,
        PassKind.PASS_90: settings.polar_product_pass_90,
    }[kind]


def kind_for_product(product_id: str, settings: Settings) -> PassKind | None:
    for kind in PassKind:
        configured = product_id_for(kind, settings)
        if configured and configured == product_id:
            return kind
    return None


def checkout_available(settings: Settings) -> bool:
    return bool(
        settings.billing_enabled
        and settings.polar_access_token
        and settings.polar_product_pass_30
        and settings.polar_product_pass_90
    )


def start_checkout(
    provider: PaymentProvider, user: User, kind: PassKind, settings: Settings
) -> str:
    """The provider's payment page for this pass. The buyer comes back to Settings."""
    if not checkout_available(settings):
        raise PaymentProviderError("Passes aren't on sale on this server.")
    success_url = f"{settings.app_url.rstrip('/')}/settings?tab=billing&checkout=success"
    return provider.create_checkout(
        product_id=product_id_for(kind, settings),
        user_id=user.id,
        email=user.email,
        success_url=success_url,
    )


# --- Webhook ----------------------------------------------------------------------------

WebhookOutcome = Literal["extended", "refunded", "duplicate", "ignored"]


def apply_order_event(
    db: Session, provider: str, event: OrderEvent, settings: Settings, now: datetime
) -> WebhookOutcome:
    """Record a paid or refunded order. Safe to call twice with the same event."""
    kind = kind_for_product(event.product_id, settings)
    if kind is None:
        # Another product in the same Polar organization: not ours to act on.
        logger.warning("Order %s is for unknown product %s", event.order_id, event.product_id)
        return "ignored"
    if event.kind == "refunded":
        return record_refund(db, provider, event.order_id, now)

    user = _lock_user(db, event.user_id)
    if user is None:
        # Money was taken and we can't tell for whom. Logged as an error so error tracking
        # alerts; answered 2xx anyway, since retrying can't fix it. Fix by hand from the
        # order in Polar's dashboard.
        logger.error("Paid order %s names no known user (%s)", event.order_id, event.user_id)
        return "ignored"
    return record_paid_order(db, user, provider, event, kind, now)


def record_paid_order(
    db: Session, user: User, provider: str, event: OrderEvent, kind: PassKind, now: datetime
) -> WebhookOutcome:
    """Insert the purchase row and extend the user's access, or do nothing if seen before.

    Idempotent through the unique (provider, provider_order_id) index: `ON CONFLICT DO
    NOTHING` inserts nothing for an order already recorded, `RETURNING` then gives no row,
    and the date is left alone. Checking "does it exist?" first and inserting after would
    leave a gap in which two deliveries both see "no".

    The caller holds a lock on the user row (`_lock_user`), so two different orders for the
    same user (two quick purchases) are applied one after the other, each starting from
    the end the other one set.
    """
    days = PASS_DAYS[kind]
    starts_at = max(now, access_until(user))
    ends_at = starts_at + timedelta(days=days)
    inserted = db.scalar(
        pg_insert(PassPurchase)
        .values(
            user_id=user.id,
            provider=provider,
            provider_order_id=event.order_id,
            kind=kind.value,
            days=days,
            amount=event.amount,
            currency=event.currency,
            starts_at=starts_at,
            ends_at=ends_at,
        )
        .on_conflict_do_nothing(index_elements=["provider", "provider_order_id"])
        .returning(PassPurchase.id)
    )
    if inserted is None:
        db.commit()  # releases the row lock
        return "duplicate"
    user.pass_ends_at = ends_at
    db.commit()
    logger.info("User %s bought %s, access until %s", user.id, kind.value, ends_at)
    return "extended"


def record_refund(db: Session, provider: str, order_id: str, now: datetime) -> WebhookOutcome:
    """Mark the purchase refunded and take its days back.

    Access never ends before now, and a refund that leaves no paid days past the trial
    clears the pass, so the account reads as "trial" (or "expired") again.
    """
    purchase = db.scalar(
        select(PassPurchase).where(
            PassPurchase.provider == provider, PassPurchase.provider_order_id == order_id
        )
    )
    if purchase is None:
        raise OrderNotRecordedError(f"Refund for order {order_id} before its payment.")
    user = _lock_user(db, purchase.user_id)
    db.refresh(purchase)  # re-read after the lock: a concurrent refund may have won
    if user is None or purchase.refunded_at is not None:
        db.commit()
        return "duplicate"
    purchase.refunded_at = now
    if user.pass_ends_at is not None:
        remaining = user.pass_ends_at - timedelta(days=purchase.days)
        # No paid time left past now or past the trial: there is no pass any more. Keeping
        # an end date that only re-covers the trial would show "Pass active" for trial days.
        user.pass_ends_at = None if remaining <= max(now, user.trial_ends_at) else remaining
    db.commit()
    logger.info("Order %s refunded; user %s access until %s", order_id, user.id, user.pass_ends_at)
    return "refunded"


def _lock_user(db: Session, user_id: int | None) -> User | None:
    """`SELECT ... FOR UPDATE`: other transactions that want this row wait until we commit.

    `populate_existing` makes SQLAlchemy overwrite an already-loaded copy with what the
    locked read returned, so we never compute from a stale date.
    """
    if user_id is None:
        return None
    return db.scalar(
        select(User)
        .where(User.id == user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


# --- What the Settings page shows -------------------------------------------------------


def billing_status(db: Session, user: User, settings: Settings, now: datetime) -> BillingRead:
    purchases = db.scalars(
        select(PassPurchase)
        .where(PassPurchase.user_id == user.id)
        .order_by(PassPurchase.created_at.desc(), PassPurchase.id.desc())
    )
    return BillingRead(
        enabled=settings.billing_enabled,
        hosted=is_hosted(settings),
        operator=is_operator(user, settings),
        state=access_state(user, settings, now),
        trial_ends_at=user.trial_ends_at,
        pass_ends_at=user.pass_ends_at,
        access_until=access_until(user),
        can_buy=checkout_available(settings),
        purchases=[PassPurchaseRead.model_validate(p) for p in purchases],
    )

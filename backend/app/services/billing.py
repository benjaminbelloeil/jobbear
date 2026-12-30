"""Hosted passes: the free plan, the 7-day trial, paid passes and pausing (6.8f).

The model, in plain words:

- Every account can track by hand for free. Email is what a pass pays for: reading
  forwarded mail with the AI and updating applications from it. That is also the only part
  that costs real money per user.
- A pass is a one-time payment for 30 or 90 days. By default nothing renews.
- A user can turn automatic renewal on. That is a subscription at the provider whose first
  charge waits until the days they already have run out. Each charge arrives as a paid
  order and adds a pass like any other, so the subscription itself never grants access
  (`pass_renewals` only remembers when the next charge is and whether it was turned off).
- Each account can try email for 7 days, once, starting when the user asks
  (`start_trial`). No card, nothing at the payment provider.
- `users.pass_ends_at` is where the paid days end. Buying adds the pass's days on top of
  whatever access is left (trial or pass), so renewing early never loses a day.
- Email works until the later of the two. After that the account is back on the free plan.
  Forwarded email is still stored, just not sent to the AI until access is back
  (`email_access_clause`, used by the email sync).
- A Season Pass can be paused twice (`pause_pass`). A paused account costs nothing to run,
  so the days wait. The limit stops one pass being switched on for a day at a time.
- The first 50 buyers get the founding price on their first pass: a discount the backend
  adds at checkout, so there is no code to share. Renewals are always full price.
- All of this only applies with BILLING_ENABLED. Off (self-hosting, development), every
  account has everything forever. The owner (ADMIN_EMAIL) always has access.

The payment provider sits behind `PaymentProvider`. Polar implements it today
(integrations/polar.py); this file never sees a Polar URL or JSON field.
"""

import logging
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import StrEnum
from typing import Literal, Protocol

from sqlalchemy import ColumnElement, and_, func, or_, select, true
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.config import Settings
from app.models import PassPurchase, PassRenewal, User
from app.schemas.billing import (
    AccessState,
    BillingRead,
    PassPurchaseRead,
    RenewalRead,
    RenewalState,
)
from app.services.magic_link import owner_email

logger = logging.getLogger(__name__)

TRIAL_DAYS = 7
PAUSES_PER_SEASON_PASS = 2


class PassKind(StrEnum):
    PASS_30 = "pass_30"
    PASS_90 = "pass_90"


FOUNDING_SPOTS = 50  # how many first passes sell at the founding price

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
    automatic: bool = False  # charged by a renewal, not bought by hand
    discount_id: str | None = None


@dataclass(frozen=True)
class RenewalEvent:
    """The state of a user's automatic renewal, from a webhook or from a call we made."""

    subscription_id: str
    product_id: str
    user_id: int | None
    amount: int
    currency: str
    next_charge_at: datetime | None
    cancel_at_period_end: bool
    payment_failed: bool
    ended_at: datetime | None
    updated_at: datetime


@dataclass(frozen=True)
class Buyer:
    """What the payment page needs to know about who is opening it."""

    currency: str = "usd"  # the one the price was shown in
    # Our server opens the page for them, so without this Polar would take the server's
    # country for theirs when it fills in the address and the tax.
    ip: str | None = None


class PaymentProviderError(Exception):
    """The provider failed or refused a call (network, bad token, unknown product)."""


class InvalidWebhookError(Exception):
    """A webhook whose signature, timestamp or shape is wrong: not from the provider."""


class OrderNotRecordedError(Exception):
    """A refund for an order we haven't recorded yet. Webhooks may arrive out of order;
    the endpoint answers non-2xx so the provider retries after the payment has landed."""


class RenewalAlreadyOnError(Exception):
    """This account already renews automatically: a second subscription would charge twice."""


class TrialUnavailableError(Exception):
    """The 7 days were already used, or a pass is running."""


class PauseError(Exception):
    """This pass can't be paused or resumed now. The message is shown to the user."""


class NoRenewalError(Exception):
    """There is no automatic renewal to turn off or back on."""


class PaymentProvider(Protocol):
    name: str

    def create_checkout(
        self,
        *,
        product_id: str,
        user_id: int,
        email: str,
        success_url: str,
        first_charge_in_days: int = 0,
        discount_id: str | None = None,
        buyer: Buyer = ...,
    ) -> str: ...

    def set_renewal(self, subscription_id: str, *, enabled: bool) -> RenewalEvent: ...

    def end_renewal(self, subscription_id: str) -> None: ...

    def customer_portal(self, *, user_id: int, return_url: str) -> str: ...

    def parse_webhook(
        self, body: bytes, headers: Mapping[str, str], now: datetime
    ) -> OrderEvent | RenewalEvent | None: ...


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
    if user.paused_at is not None:
        return "paused"
    if user.pass_ends_at is not None and user.pass_ends_at > now:
        return "pass"
    if user.trial_ends_at > now:
        return "trial"
    return "free"


def has_email_access(user: User, settings: Settings, now: datetime) -> bool:
    """May JobBear read this account's email, and send from its Gmail, right now?"""
    return access_state(user, settings, now) not in ("free", "paused")


def email_access_clause(settings: Settings, now: datetime) -> ColumnElement[bool]:
    """`has_email_access` as SQL on `users`, for queries over many accounts (the email sync).

    Postgres `greatest()` skips NULLs, so an account with no pass compares its trial only.
    """
    if not settings.billing_enabled:
        return true()
    return or_(
        User.email == owner_email(settings),
        and_(
            User.paused_at.is_(None),
            func.greatest(User.trial_ends_at, User.pass_ends_at) > now,
        ),
    )


# --- Trial and pause --------------------------------------------------------------------


def can_start_trial(user: User, settings: Settings, now: datetime) -> bool:
    return user.trial_started_at is None and access_state(user, settings, now) == "free"


def start_trial(db: Session, user: User, settings: Settings, now: datetime) -> None:
    """Start the account's 7 days of email. Once per account.

    The row is locked first, so two clicks can't both see "never started".
    """
    locked = _lock_user(db, user.id)
    if locked is None or not can_start_trial(locked, settings, now):
        db.rollback()
        raise TrialUnavailableError
    locked.trial_started_at = now
    locked.trial_ends_at = now + timedelta(days=TRIAL_DAYS)
    db.commit()


def _pausable(db: Session, user: User, now: datetime) -> list[PassPurchase]:
    """This user's Season Passes that still have days and a pause left, oldest first."""
    return list(
        db.scalars(
            select(PassPurchase)
            .where(
                PassPurchase.user_id == user.id,
                PassPurchase.kind == PassKind.PASS_90.value,
                PassPurchase.refunded_at.is_(None),
                PassPurchase.ends_at > (user.paused_at or now),
                PassPurchase.pauses_used < PAUSES_PER_SEASON_PASS,
            )
            .order_by(PassPurchase.starts_at)
        )
    )


def _pause_problem(db: Session, user: User, settings: Settings, now: datetime) -> str | None:
    """Why this account can't pause now, in words for the user. None = it can."""
    if access_state(user, settings, now) != "pass":
        return "There is no pass running to pause."
    if user.trial_ends_at > now:
        return "Your free days are still running. You can pause once your pass starts."
    if not _pausable(db, user, now):
        return "Only a Season Pass can be paused, up to twice."
    renewal = live_renewal(db, user.id)
    if renewal is not None and not renewal.cancel_at_period_end:
        # The provider would still charge on the old date, for days that aren't needed yet.
        return "Cancel automatic renewal first, then pause."
    return None


def pause_pass(db: Session, user: User, settings: Settings, now: datetime) -> None:
    """Stop the clock: email is off and the days left are kept until `resume_pass`."""
    locked = _lock_user(db, user.id)
    problem = _pause_problem(db, locked, settings, now) if locked else "There is no pass to pause."
    if locked is None or problem:
        db.rollback()
        raise PauseError(problem)
    _pausable(db, locked, now)[0].pauses_used += 1
    locked.paused_at = now
    db.commit()


def resume_pass(db: Session, user: User, now: datetime) -> None:
    """Start the clock again, with as many days as when it stopped."""
    locked = _lock_user(db, user.id)
    if locked is None or locked.paused_at is None:
        db.rollback()
        raise PauseError("Your pass isn't paused.")
    _resume(db, locked, now)
    db.commit()


def _resume(db: Session, user: User, now: datetime) -> None:
    """Move every date after the pause later by the time spent paused. No commit; the caller
    holds the lock on the user row."""
    if user.paused_at is None or user.pass_ends_at is None:
        return
    paused_at, away = user.paused_at, now - user.paused_at
    for purchase in db.scalars(
        select(PassPurchase).where(
            PassPurchase.user_id == user.id,
            PassPurchase.refunded_at.is_(None),
            PassPurchase.ends_at > paused_at,
        )
    ):
        if purchase.starts_at > paused_at:
            purchase.starts_at += away
        purchase.ends_at += away
    user.pass_ends_at += away
    user.paused_at = None
    db.flush()


# --- Checkout ---------------------------------------------------------------------------


def product_id_for(kind: PassKind, settings: Settings) -> str:
    return {
        PassKind.PASS_30: settings.polar_product_pass_30,
        PassKind.PASS_90: settings.polar_product_pass_90,
    }[kind]


def renewal_product_id_for(kind: PassKind, settings: Settings) -> str:
    return {
        PassKind.PASS_30: settings.polar_product_renew_30,
        PassKind.PASS_90: settings.polar_product_renew_90,
    }[kind]


def kind_for_product(product_id: str, settings: Settings) -> PassKind | None:
    """Which pass a product sells, bought by hand or charged by a renewal."""
    if not product_id:
        return None
    for kind in PassKind:
        if product_id in (product_id_for(kind, settings), renewal_product_id_for(kind, settings)):
            return kind
    return None


def checkout_available(settings: Settings) -> bool:
    return bool(
        settings.billing_enabled
        and settings.polar_access_token
        and settings.polar_product_pass_30
        and settings.polar_product_pass_90
    )


def founding_discounts(settings: Settings) -> dict[PassKind, str]:
    """The founding-price discount for each pass. Empty unless both are set."""
    ids = {
        PassKind.PASS_30: settings.polar_discount_founding_30,
        PassKind.PASS_90: settings.polar_discount_founding_90,
    }
    return ids if all(ids.values()) else {}


def founding_price_open(db: Session, user: User, settings: Settings) -> bool:
    """Does this user's next pass sell at the founding price?

    Yes while it is their first pass and spots are left. A refunded pass counts for neither:
    the buyer may try again and the spot is free.

    Two people can open the last spot's payment page at once and both pay. That sells one
    pass too many at $3 or $10 less, which is cheaper than holding spots for people who never
    finish paying.
    """
    if not founding_discounts(settings):
        return False
    kept = PassPurchase.refunded_at.is_(None)
    if db.scalar(select(PassPurchase.id).where(PassPurchase.user_id == user.id, kept).limit(1)):
        return False
    sold = db.scalar(
        select(func.count()).select_from(PassPurchase).where(PassPurchase.founding, kept)
    )
    return (sold or 0) < FOUNDING_SPOTS


def start_checkout(
    db: Session,
    provider: PaymentProvider,
    user: User,
    kind: PassKind,
    settings: Settings,
    buyer: Buyer,
) -> str:
    """The provider's payment page for this pass. The buyer comes back to Settings."""
    if not checkout_available(settings):
        raise PaymentProviderError("Passes aren't on sale on this server.")
    return provider.create_checkout(
        product_id=product_id_for(kind, settings),
        user_id=user.id,
        email=user.email,
        success_url=_billing_page(settings, "&checkout=success"),
        buyer=buyer,
        discount_id=(
            founding_discounts(settings)[kind] if founding_price_open(db, user, settings) else None
        ),
    )


def _billing_page(settings: Settings, query: str = "") -> str:
    return f"{settings.app_url.rstrip('/')}/settings?tab=billing{query}"


# --- Automatic renewal ------------------------------------------------------------------


def auto_renew_available(settings: Settings) -> bool:
    return bool(
        checkout_available(settings)
        and settings.polar_product_renew_30
        and settings.polar_product_renew_90
    )


def live_renewal(db: Session, user_id: int) -> PassRenewal | None:
    """The renewal that hasn't ended, turned off or not. At most one (unique index)."""
    return db.scalar(
        select(PassRenewal).where(PassRenewal.user_id == user_id, PassRenewal.ended_at.is_(None))
    )


def start_auto_renew(
    db: Session,
    provider: PaymentProvider,
    user: User,
    kind: PassKind,
    settings: Settings,
    now: datetime,
    buyer: Buyer,
) -> str:
    """The payment page where the user saves a card for automatic renewal.

    Nothing is charged while they still have days: the first charge waits that many whole
    days. Rounded down, so it lands up to a day before access ends, never after; the pass
    it buys starts where the old one ends, so no day is lost. With no full day left, the
    first charge is now.
    """
    if not auto_renew_available(settings):
        raise PaymentProviderError("Automatic renewal isn't available on this server.")
    if user.paused_at is not None:
        raise PauseError("Resume your pass before turning on automatic renewal.")
    if live_renewal(db, user.id) is not None:
        raise RenewalAlreadyOnError
    return provider.create_checkout(
        product_id=renewal_product_id_for(kind, settings),
        user_id=user.id,
        email=user.email,
        success_url=_billing_page(settings, "&checkout=renewal"),
        buyer=buyer,
        first_charge_in_days=max(0, (access_until(user) - now).days),
    )


def set_auto_renew(
    db: Session,
    provider: PaymentProvider,
    user: User,
    enabled: bool,
    settings: Settings,
    now: datetime,
) -> None:
    """Turn renewal off, or back on before the period ends. Paid days are never touched.

    The provider is told first and our row follows its answer: if the call fails, we never
    show "off" while the card would still be charged.
    """
    renewal = live_renewal(db, user.id)
    if renewal is None:
        raise NoRenewalError
    if enabled and user.paused_at is not None:
        raise PauseError("Resume your pass before turning on automatic renewal.")
    if renewal.payment_failed and not enabled:
        # "Stop at the end of the period" would leave the failed charge being retried for
        # up to three weeks. The user said stop, so end it now: no paid days hang on it.
        provider.end_renewal(renewal.provider_subscription_id)
        renewal.ended_at = now
        db.commit()
        return
    event = provider.set_renewal(renewal.provider_subscription_id, enabled=enabled)
    apply_renewal_event(db, provider.name, event, settings)


def stop_renewal_for_deletion(db: Session, provider: PaymentProvider, user: User) -> None:
    """End the subscription before its account is deleted, or the card keeps being charged.

    Raises PaymentProviderError if the provider can't be reached: the caller must then not
    delete the account, since our row is the only link to the subscription.
    """
    renewal = live_renewal(db, user.id)
    if renewal is not None:
        provider.end_renewal(renewal.provider_subscription_id)


def open_portal(provider: PaymentProvider, user: User, settings: Settings) -> str:
    """The provider's page for changing the card and downloading receipts."""
    if not checkout_available(settings):
        raise PaymentProviderError("Payments aren't set up on this server.")
    return provider.customer_portal(user_id=user.id, return_url=_billing_page(settings))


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
    founding = event.discount_id in founding_discounts(settings).values()
    return record_paid_order(db, user, provider, event, kind, now, founding=founding)


def record_paid_order(
    db: Session,
    user: User,
    provider: str,
    event: OrderEvent,
    kind: PassKind,
    now: datetime,
    *,
    founding: bool,
) -> WebhookOutcome:
    """Insert the purchase row and extend the user's access, or do nothing if seen before.

    Idempotent through the unique (provider, provider_order_id) index: `ON CONFLICT DO
    NOTHING` inserts nothing for an order already recorded, `RETURNING` then gives no row,
    and the date is left alone. Checking "does it exist?" first and inserting after would
    leave a gap in which two deliveries both see "no".

    The caller holds a lock on the user row (`_lock_user`), so two different orders for the
    same user (two quick purchases) are applied one after the other, each starting from
    the end the other one set.

    Paying while paused resumes the pass: someone who buys days wants to use them.
    """
    _resume(db, user, now)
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
            automatic=event.automatic,
            founding=founding,
            amount=event.amount,
            currency=event.currency,
            starts_at=starts_at,
            ends_at=ends_at,
        )
        .on_conflict_do_nothing(index_elements=["provider", "provider_order_id"])
        .returning(PassPurchase.id)
    )
    if inserted is None:
        db.rollback()  # releases the row lock, and undoes the resume: nothing was bought
        return "duplicate"
    user.pass_ends_at = ends_at
    db.commit()
    logger.info("User %s bought %s, access until %s", user.id, kind.value, ends_at)
    return "extended"


def apply_renewal_event(
    db: Session, provider: str, event: RenewalEvent, settings: Settings
) -> Literal["updated", "stale", "ignored"]:
    """Copy the provider's subscription state into `pass_renewals`. Safe to repeat.

    Webhooks can arrive out of order, so "turned off" could be followed by an older "on".
    Each event carries the time the provider last changed the subscription; one older than
    what we stored is skipped.
    """
    kind = kind_for_product(event.product_id, settings)
    if kind is None:
        logger.warning(
            "Subscription %s is for unknown product %s", event.subscription_id, event.product_id
        )
        return "ignored"
    user = _lock_user(db, event.user_id)
    if user is None:
        # Expected right after an account is deleted. Otherwise someone may be paying for an
        # account we can't find: the error log makes it visible.
        level = logging.INFO if event.ended_at else logging.ERROR
        logger.log(level, "Subscription %s names no known user", event.subscription_id)
        db.commit()
        return "ignored"

    renewal = db.scalar(
        select(PassRenewal).where(
            PassRenewal.provider == provider,
            PassRenewal.provider_subscription_id == event.subscription_id,
        )
    )
    if renewal is not None and event.updated_at < renewal.provider_updated_at:
        db.commit()  # releases the row lock
        return "stale"
    if renewal is None:
        other = live_renewal(db, user.id)
        if other is not None and event.ended_at is None:
            # Two subscriptions at once would charge twice. We refuse a second checkout and
            # Polar allows one per customer, so this needs a person: cancel one there.
            logger.error(
                "User %s has two live subscriptions: %s and %s",
                user.id,
                other.provider_subscription_id,
                event.subscription_id,
            )
            db.commit()
            return "ignored"
        renewal = PassRenewal(
            user_id=user.id, provider=provider, provider_subscription_id=event.subscription_id
        )
        db.add(renewal)
    renewal.kind = kind.value
    renewal.amount = event.amount
    renewal.currency = event.currency
    renewal.next_charge_at = event.next_charge_at
    renewal.cancel_at_period_end = event.cancel_at_period_end
    renewal.payment_failed = event.payment_failed
    renewal.ended_at = event.ended_at
    renewal.provider_updated_at = event.updated_at
    db.commit()
    return "updated"


def record_refund(db: Session, provider: str, order_id: str, now: datetime) -> WebhookOutcome:
    """Mark the purchase refunded and take its days back.

    Access never ends before now, and a refund that leaves no paid days past the trial
    clears the pass, so the account reads as "trial" (or "free") again.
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
        # While paused, the clock stands still at paused_at.
        clock = user.paused_at or now
        if remaining <= max(clock, user.trial_ends_at):
            user.pass_ends_at = user.paused_at = None
        else:
            user.pass_ends_at = remaining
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


def _renewal_read(renewal: PassRenewal | None) -> RenewalRead | None:
    if renewal is None:
        return None
    state: RenewalState = "on"
    if renewal.payment_failed:
        state = "payment_failed"
    elif renewal.cancel_at_period_end:
        state = "canceled"
    return RenewalRead(
        kind=PassKind(renewal.kind).value,
        state=state,
        amount=renewal.amount,
        currency=renewal.currency,
        next_charge_at=renewal.next_charge_at,
    )


def billing_status(db: Session, user: User, settings: Settings, now: datetime) -> BillingRead:
    pauses_left = sum(PAUSES_PER_SEASON_PASS - p.pauses_used for p in _pausable(db, user, now))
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
        trial_started_at=user.trial_started_at,
        trial_ends_at=user.trial_ends_at,
        can_start_trial=can_start_trial(user, settings, now),
        pass_ends_at=user.pass_ends_at,
        access_until=access_until(user),
        paused_at=user.paused_at,
        pauses_left=pauses_left,
        can_pause=_pause_problem(db, user, settings, now) is None,
        can_buy=checkout_available(settings),
        can_auto_renew=auto_renew_available(settings),
        founding_price=founding_price_open(db, user, settings),
        renewal=_renewal_read(live_renewal(db, user.id)),
        purchases=[PassPurchaseRead.model_validate(p) for p in purchases],
    )

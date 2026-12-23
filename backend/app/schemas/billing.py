from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

# unlimited: billing is off, or this is the owner. trial / pass: may write until
# access_until. expired: read-only until a pass is bought.
AccessState = Literal["unlimited", "trial", "pass", "expired"]
PassKindName = Literal["pass_30", "pass_90"]
# on: the next charge is coming. canceled: turned off, can be turned back on until the
# period ends. payment_failed: the last charge failed and is being retried.
RenewalState = Literal["on", "canceled", "payment_failed"]


class PassPurchaseRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    kind: PassKindName
    days: int
    automatic: bool
    amount: int
    currency: str
    starts_at: datetime
    ends_at: datetime
    created_at: datetime
    refunded_at: datetime | None


class RenewalRead(BaseModel):
    kind: PassKindName
    state: RenewalState
    amount: int  # listed price per charge, in cents
    currency: str
    next_charge_at: datetime | None


class BillingRead(BaseModel):
    enabled: bool
    # A server that runs JobBear for other people: the AI key and settings are the
    # operator's, so the app never tells the user to edit .env (services.billing.is_hosted).
    hosted: bool
    # This account runs the server: always true when self-hosting, else only for ADMIN_EMAIL.
    operator: bool
    state: AccessState
    trial_ends_at: datetime
    pass_ends_at: datetime | None
    access_until: datetime
    # Passes are on sale on this server (billing on and Polar configured).
    can_buy: bool
    # Automatic renewal can be turned on (its two recurring products are configured too).
    can_auto_renew: bool
    # This account's next pass sells at the founding price (services.billing.founding_price_open).
    founding_price: bool
    # None = off, which is how every account starts.
    renewal: RenewalRead | None
    purchases: list[PassPurchaseRead]


class CheckoutRequest(BaseModel):
    kind: PassKindName


class RenewalUpdate(BaseModel):
    enabled: bool


class CheckoutResponse(BaseModel):
    url: str

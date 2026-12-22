from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

# unlimited: billing is off, or this is the owner. trial / pass: may write until
# access_until. expired: read-only until a pass is bought.
AccessState = Literal["unlimited", "trial", "pass", "expired"]
PassKindName = Literal["pass_30", "pass_90"]


class PassPurchaseRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    kind: PassKindName
    days: int
    amount: int
    currency: str
    starts_at: datetime
    ends_at: datetime
    created_at: datetime
    refunded_at: datetime | None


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
    purchases: list[PassPurchaseRead]


class CheckoutRequest(BaseModel):
    kind: PassKindName


class CheckoutResponse(BaseModel):
    url: str

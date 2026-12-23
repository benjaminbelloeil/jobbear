from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class PassPurchase(Base):
    """One paid pass: a history row, written once per order and never overwritten.

    Like `status_events` for applications, the user's current state (`users.pass_ends_at`)
    is a summary and these rows are the record of how it got there: which order, how many
    days, what was paid, and whether it was refunded.

    `(provider, provider_order_id)` is unique. That is what makes the payment webhook
    idempotent: Polar retries a webhook until it gets a 2xx, so the same order can arrive
    twice, and the second insert finds the row and changes nothing (services.billing).
    """

    __tablename__ = "pass_purchases"
    __table_args__ = (
        Index("uq_pass_purchases_order", "provider", "provider_order_id", unique=True),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    # "polar" today. Stored so a later provider's order ids can never collide with these.
    provider: Mapped[str] = mapped_column(String(20))
    provider_order_id: Mapped[str] = mapped_column(String(100))
    # "pass_30" or "pass_90" (services.billing.PassKind) and the days it added.
    kind: Mapped[str] = mapped_column(String(20))
    days: Mapped[int] = mapped_column(Integer)
    # True when an automatic renewal (pass_renewals) charged this, False when bought by hand.
    automatic: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    # True when sold at the founding price: it holds one of the 50 spots until refunded.
    founding: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    # What the buyer paid, in the smallest unit (cents), as the provider reported it.
    amount: Mapped[int] = mapped_column(Integer)
    currency: Mapped[str] = mapped_column(String(3))
    # The stretch of time this pass covers. It starts at the end of the previous pass (or
    # the trial) when bought early, so no paid day is lost by renewing ahead of time.
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    refunded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # How many times this pass was paused. Only a Season Pass allows it (services.billing).
    pauses_used: Mapped[int] = mapped_column(Integer, server_default=text("0"))

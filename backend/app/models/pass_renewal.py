from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class PassRenewal(Base):
    """One automatic renewal a user turned on: our copy of the provider's subscription.

    It says when the next charge is and whether it's still coming. It never grants access:
    only a paid order does, through `pass_purchases`, exactly like a pass bought by hand.
    So a wrong or late row here can show a wrong date, but can't give or take away a day.

    A user can have several over time (turned off, turned on again later), but only one
    that hasn't ended: `uq_pass_renewals_one_live` makes the database refuse a second.
    """

    __tablename__ = "pass_renewals"
    __table_args__ = (
        Index("uq_pass_renewals_subscription", "provider", "provider_subscription_id", unique=True),
        Index(
            "uq_pass_renewals_one_live",
            "user_id",
            unique=True,
            postgresql_where=text("ended_at IS NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    provider: Mapped[str] = mapped_column(String(20))
    provider_subscription_id: Mapped[str] = mapped_column(String(100))
    # "pass_30" or "pass_90": what each charge buys.
    kind: Mapped[str] = mapped_column(String(20))
    # Listed price per charge, in the smallest unit (cents). Polar adds tax on top only in
    # the US, Canada and India; elsewhere the price already includes it.
    amount: Mapped[int] = mapped_column(Integer)
    currency: Mapped[str] = mapped_column(String(3))
    # When the current period ends: the next charge, or the end if it was turned off.
    next_charge_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Turned off by the user, but the period isn't over yet, so it can be turned back on.
    cancel_at_period_end: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    # The last charge failed and the provider is retrying it.
    payment_failed: Mapped[bool] = mapped_column(Boolean, server_default=text("false"))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The charge date the last reminder email was about (services/renewal_reminders.py).
    reminded_for: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The provider's own "last changed" time. Webhooks can arrive out of order; one that is
    # older than this is skipped (services.billing.apply_renewal_event).
    provider_updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class Preferences(Base):
    """What a user chose in the app, as opposed to what the server owner set in .env.

    One row per user, keyed by user_id. A NULL means "not chosen yet": weekly_goal then
    falls back to settings.weekly_goal.
    """

    __tablename__ = "preferences"
    __table_args__ = (CheckConstraint("weekly_goal BETWEEN 1 AND 200", name="ck_weekly_goal"),)

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    weekly_goal: Mapped[int | None]
    # Set when the user finishes or skips onboarding; the app stops sending them there.
    onboarding_completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

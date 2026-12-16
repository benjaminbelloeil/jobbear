from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base

# JobBear has one user today, so preferences are one row with this id. Multi-user (6.8d)
# turns this into one row per user (a user_id instead of the fixed id).
SINGLE_ROW_ID = 1


class Preferences(Base):
    """What the user chose in the app, as opposed to what the server owner set in .env.

    A NULL means "not chosen yet": weekly_goal then falls back to settings.weekly_goal.
    """

    __tablename__ = "preferences"
    __table_args__ = (CheckConstraint("weekly_goal BETWEEN 1 AND 200", name="ck_weekly_goal"),)

    id: Mapped[int] = mapped_column(primary_key=True, default=SINGLE_ROW_ID)
    weekly_goal: Mapped[int | None]
    # Set when the user finishes or skips onboarding; the app stops sending them there.
    onboarding_completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

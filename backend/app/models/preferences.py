from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class Preferences(Base):
    """What a user chose in the app, as opposed to what the server owner set in .env.

    One row per user, keyed by user_id. A NULL means "not chosen yet": the server's default
    (settings.weekly_goal and so on) then applies, see services.user_settings.
    """

    __tablename__ = "preferences"
    __table_args__ = (
        CheckConstraint("weekly_goal BETWEEN 1 AND 200", name="ck_weekly_goal"),
        CheckConstraint("ghosted_after_days BETWEEN 7 AND 90", name="ck_ghosted_after_days"),
        CheckConstraint("auto_update_above BETWEEN 50 AND 99", name="ck_auto_update_above"),
    )

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    weekly_goal: Mapped[int | None]
    # Days of silence before an application counts as ghosted (services.ghosting).
    ghosted_after_days: Mapped[int | None]
    # Percent: how sure the AI must be to change a status by itself. Below it, the email
    # waits in the inbox. A whole percent, because that is what the slider picks.
    auto_update_above: Mapped[int | None]
    # Set when the user finishes or skips onboarding; the app stops sending them there.
    onboarding_completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

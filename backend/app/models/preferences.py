from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String, Text, text
from sqlalchemy.dialects.postgresql import ARRAY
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
        CheckConstraint("follow_up_after_days BETWEEN 3 AND 60", name="ck_follow_up_after_days"),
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
    # Quiet days before the dashboard suggests a follow-up.
    follow_up_after_days: Mapped[int | None]
    # Addresses and domains whose email is dropped at intake, lowercase, without "@" in
    # front of a domain. A short list read whole each time, so an array and not a table.
    blocked_senders: Mapped[list[str]] = mapped_column(
        ARRAY(Text), default=list, server_default=text("'{}'")
    )
    # IANA name, e.g. "America/Mexico_City", kept up to date by the browser. A forwarded email
    # gives the original time without a zone, and only the user's own zone can place it.
    time_zone: Mapped[str | None] = mapped_column(String(64))
    # Set when the user finishes or skips onboarding; the app stops sending them there.
    onboarding_completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

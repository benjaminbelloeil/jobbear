from datetime import datetime

from sqlalchemy import DateTime, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class SyncRun(Base):
    """The result of one email sync pass: a scheduled one, or the owner's "Sync now".

    A customer's "Sync now" covers only their emails, so it isn't recorded here.

    Kept so the status page can say when the last sync ran and what went wrong, after a
    restart too. One small row per run; nothing in it is email content.
    """

    __tablename__ = "sync_runs"

    id: Mapped[int] = mapped_column(primary_key=True)
    finished_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        # serves: "the latest run" (ORDER BY finished_at DESC LIMIT 1)
        index=True,
    )
    fetched: Mapped[int] = mapped_column(default=0)
    processed: Mapped[int] = mapped_column(default=0)
    matched: Mapped[int] = mapped_column(default=0)
    auto_updated: Mapped[int] = mapped_column(default=0)
    needs_review: Mapped[int] = mapped_column(default=0)
    errors: Mapped[int] = mapped_column(default=0)
    stopped_early: Mapped[bool] = mapped_column(default=False)
    fetch_error: Mapped[str | None] = mapped_column(String(500))

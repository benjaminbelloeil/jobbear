from datetime import datetime

from sqlalchemy import DateTime, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class SyncCheckpoint(Base):
    """How far an email source has been read, so the next pass knows where to start.

    One row per source (`name`, e.g. "gmail"). `position` is the received time of the
    newest message the source has handed us, stored or not. The newest *stored* email is
    not enough: job alerts are skipped without a row, and a batch made only of skipped
    emails would then never move the cursor, so every later pass would re-read them.
    """

    __tablename__ = "sync_checkpoints"

    name: Mapped[str] = mapped_column(String(50), primary_key=True)
    position: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

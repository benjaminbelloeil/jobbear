from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class ExtensionConnection(Base):
    """A browser whose JobBear extension may save jobs to this account.

    The extension makes up a long random key and keeps it. Only its SHA-256 comes here, by way
    of the page where the user clicks Connect: the key itself is never shown, sent through a
    page, or stored on the server. It opens the /extension routes and nothing else, and it works
    until the user disconnects (the row is deleted).
    """

    __tablename__ = "extension_connections"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    key_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

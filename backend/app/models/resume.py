from datetime import datetime

from sqlalchemy import (
    DateTime,
    ForeignKey,
    Index,
    LargeBinary,
    String,
    UniqueConstraint,
    false,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class Resume(Base):
    """One version of the user's resume: a name they chose and the PDF itself.

    The PDF lives in the database, not in a file store: a few small files per user, and this
    way the nightly backup, account deletion and self-hosting cover it with nothing to set up.
    """

    __tablename__ = "resumes"
    # Two versions with one name can't be told apart in the "Resume sent" picker. The index
    # behind this also serves the list (WHERE user_id = ...).
    __table_args__ = (
        UniqueConstraint("user_id", "name", name="uq_resumes_user_name"),
        # At most one default per user, whatever two requests at once try to do.
        Index(
            "uq_resumes_one_default",
            "user_id",
            unique=True,
            postgresql_where=text("is_default"),
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(80))
    file_name: Mapped[str] = mapped_column(String(200))
    size_bytes: Mapped[int]
    # The version new applications get when nobody says which one was sent.
    is_default: Mapped[bool] = mapped_column(default=False, server_default=false())
    # deferred: read only when asked for, so listing versions doesn't load every PDF.
    data: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

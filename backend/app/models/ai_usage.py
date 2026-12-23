from datetime import date

from sqlalchemy import BigInteger, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class AiUsage(Base):
    """How many tokens the AI billed on one day, per model.

    Gemini has no API that reports what you've spent, so JobBear counts the tokens each
    answer says it used. Totals only: no account, no email.
    """

    __tablename__ = "ai_usage"

    day: Mapped[date] = mapped_column(primary_key=True)  # UTC
    model: Mapped[str] = mapped_column(String(100), primary_key=True)
    calls: Mapped[int]
    input_tokens: Mapped[int] = mapped_column(BigInteger)
    output_tokens: Mapped[int] = mapped_column(BigInteger)

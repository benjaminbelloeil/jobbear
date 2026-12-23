"""Count the tokens every AI call uses, so the owner can see what the AI really costs."""

import logging
from collections.abc import Callable
from contextlib import AbstractContextManager
from datetime import UTC, datetime

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.integrations.classifier import ClassificationResult, Classifier, TokenUsage
from app.models import AiUsage

logger = logging.getLogger(__name__)


def record_ai_usage(db: Session, usage: TokenUsage, now: datetime) -> None:
    """Add one call to its day's row, creating the row on the first call.

    One INSERT ... ON CONFLICT DO UPDATE, so Postgres does the adding: reading the total and
    writing it back would lose a call when two land at the same moment.
    """
    row = insert(AiUsage).values(
        day=now.astimezone(UTC).date(),
        model=usage.model,
        calls=1,
        input_tokens=usage.input_tokens,
        output_tokens=usage.output_tokens,
    )
    db.execute(
        row.on_conflict_do_update(
            index_elements=[AiUsage.day, AiUsage.model],
            set_={
                "calls": AiUsage.calls + row.excluded.calls,
                "input_tokens": AiUsage.input_tokens + row.excluded.input_tokens,
                "output_tokens": AiUsage.output_tokens + row.excluded.output_tokens,
            },
        )
    )
    db.commit()


def metered(
    classify: Classifier,
    open_session: Callable[[], AbstractContextManager[Session]],
    now: Callable[[], datetime] = lambda: datetime.now(UTC),
) -> Classifier:
    """Wrap `classify` so each call's tokens are recorded.

    In a session of its own: the call is billed even if the sync then rolls back that email.
    A failure here is logged and nothing more, because a counter must never stop an email.
    """

    def wrapper(subject: str, snippet: str) -> ClassificationResult:
        result = classify(subject, snippet)
        if result.usage is not None:
            try:
                with open_session() as db:
                    record_ai_usage(db, result.usage, now())
            except Exception:
                logger.exception("Couldn't record AI usage")
        return result

    return wrapper

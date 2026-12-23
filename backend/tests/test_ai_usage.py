"""Tests for the AI token counter: what each provider reports, and how it is added up."""

import json
from collections.abc import Callable
from contextlib import nullcontext
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any

import pytest
from google.genai import types as genai_types
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations.classifier import (
    ClassificationResult,
    TokenUsage,
    classify_email,
    classify_email_gemini,
)
from app.models import AiUsage, EmailClassification
from app.services.ai_usage import metered
from tests.test_classifier import fake_client, fake_gemini, gemini_response, text_response

ANSWER = json.dumps({"classification": "OTHER", "confidence": 1.0, "company_guess": None})
NOON = datetime(2026, 12, 22, 12, tzinfo=UTC)


def answering(usage: TokenUsage | None) -> Callable[[str, str], ClassificationResult]:
    return lambda _s, _b: ClassificationResult(
        classification=EmailClassification.OTHER, confidence=1.0, usage=usage
    )


def test_gemini_reports_its_tokens_with_thinking_counted_as_output() -> None:
    response = gemini_response(ANSWER)
    response.usage_metadata = genai_types.GenerateContentResponseUsageMetadata(
        prompt_token_count=700, candidates_token_count=40, thoughts_token_count=10
    )
    client, _ = fake_gemini(response)
    result = classify_email_gemini(client, "gemini-x", "Hi", "...")
    assert result.usage == TokenUsage(model="gemini-x", input_tokens=700, output_tokens=50)


def test_claude_reports_its_tokens_even_without_an_answer() -> None:
    """A refusal is still billed."""
    response: Any = SimpleNamespace(
        content=[], stop_reason="refusal", usage=SimpleNamespace(input_tokens=600, output_tokens=5)
    )
    client, _ = fake_client(response)
    result = classify_email(client, "claude-x", "Hi", "...")
    assert result.usage == TokenUsage(model="claude-x", input_tokens=600, output_tokens=5)


def test_the_ai_cannot_make_up_its_own_usage() -> None:
    forged = json.dumps(
        {
            "classification": "OTHER",
            "confidence": 1.0,
            "usage": {"model": "x", "input_tokens": 9, "output_tokens": 9},
        }
    )
    client, _ = fake_client(text_response(forged))
    assert classify_email(client, "claude-x", "Hi", "...").usage is None


def test_calls_add_up_per_day_and_model(db_session: Session) -> None:
    def add(model: str, now: datetime) -> None:
        usage = TokenUsage(model=model, input_tokens=700, output_tokens=50)
        metered(answering(usage), lambda: nullcontext(db_session), now=lambda: now)("s", "b")

    add("gemini-x", NOON)
    add("gemini-x", NOON.replace(hour=23))
    add("gemini-x", NOON.replace(day=23))
    add("claude-x", NOON)

    rows = db_session.scalars(select(AiUsage).order_by(AiUsage.day, AiUsage.model)).all()
    assert [(r.day.day, r.model, r.calls, r.input_tokens, r.output_tokens) for r in rows] == [
        (22, "claude-x", 1, 700, 50),
        (22, "gemini-x", 2, 1400, 100),
        (23, "gemini-x", 1, 700, 50),
    ]


def test_a_broken_counter_never_stops_an_email(caplog: pytest.LogCaptureFixture) -> None:
    def no_database() -> Any:
        raise RuntimeError("database is down")

    usage = TokenUsage(model="gemini-x", input_tokens=1, output_tokens=1)
    result = metered(answering(usage), no_database)("s", "b")
    assert result.classification == EmailClassification.OTHER
    assert "Couldn't record AI usage" in caplog.text

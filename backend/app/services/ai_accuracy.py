"""Measure how well a model sorts job emails, on invented emails whose right answer is known.

The tests check our code around the AI with a stand-in; this checks the AI's own answers.
Run it with `python -m app.scripts.measure_ai`. The emails are in backend/evals/.

A wrong answer is not always as bad, so they are counted apart:
    - unsure (below the threshold): it waits in the review inbox. Costs a click.
    - wrong change: sure, wrong, and it changes the application's status without asking.
    - missed news: sure that nothing happened, when the company rejected, invited or offered.
    - the rest (CONFIRMATION for OTHER or back) changes no status. A missed confirmation can
      still mean that its application is not added.

This measures the model alone. The sync has more rules on top (services.email_sync: unknown
senders, applications that were not finished), so it is stricter than these numbers.
"""

import json
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, TypeAdapter

from app.config import Settings, settings
from app.integrations.classifier import (
    ClassificationResult,
    Classifier,
    should_auto_update,
    status_for_classification,
)
from app.models import Email, EmailClassification
from app.services.email_intake import ai_text, make_snippet

EMAILS_PATH = Path(__file__).resolve().parents[2] / "evals" / "job_emails.jsonl"
# Calls at the same time. Pacing (ai_requests_per_minute) still spaces out their starts.
WORKERS = 8

# Dollars per million tokens: (input, output, where thinking counts as output). Checked
# 2026-12-25 on the providers' price pages; look again before relying on them. A model that
# isn't here is measured without a cost.
PRICES: dict[str, tuple[float, float]] = {
    "claude-haiku-5-5": (0.10, 0.50),
    "gemini-3.1-flash-lite": (0.25, 1.50),
    "gemini-3.5-flash-lite": (0.30, 2.50),
}


class LabelledEmail(BaseModel):
    """One invented email and the label a careful person would give it."""

    id: str
    language: Literal["en", "es", "de"]
    label: EmailClassification
    subject: str
    body: str


@dataclass(frozen=True)
class Answer:
    email: LabelledEmail
    result: ClassificationResult

    @property
    def is_correct(self) -> bool:
        return self.result.classification == self.email.label


@dataclass
class Report:
    threshold: float
    answers: list[Answer] = field(default_factory=list)
    # Emails the API didn't answer: (id, error). Not scored, since the model said nothing.
    failures: list[tuple[str, Exception]] = field(default_factory=list)

    @property
    def total(self) -> int:
        return len(self.answers)

    @property
    def correct(self) -> int:
        return sum(answer.is_correct for answer in self.answers)

    @property
    def review(self) -> int:
        return sum(answer.result.confidence < self.threshold for answer in self.answers)

    @property
    def wrong_changes(self) -> list[Answer]:
        return [
            answer
            for answer in self.answers
            if not answer.is_correct and should_auto_update(answer.result, self.threshold)
        ]

    @property
    def missed_news(self) -> list[Answer]:
        return [
            answer
            for answer in self.answers
            if answer.result.confidence >= self.threshold
            and status_for_classification(answer.result.classification) is None
            and status_for_classification(answer.email.label) is not None
        ]

    @property
    def other_mistakes(self) -> list[Answer]:
        costly = [*self.wrong_changes, *self.missed_news]
        return [a for a in self.answers if not a.is_correct and a not in costly]

    @property
    def input_tokens(self) -> int:
        return sum(a.result.usage.input_tokens for a in self.answers if a.result.usage)

    @property
    def output_tokens(self) -> int:
        return sum(a.result.usage.output_tokens for a in self.answers if a.result.usage)

    def only(self, label: EmailClassification) -> "Report":
        """The same report for the emails whose right answer is `label`."""
        return Report(self.threshold, [a for a in self.answers if a.email.label == label])


def load_emails(path: Path = EMAILS_PATH) -> list[LabelledEmail]:
    lines = path.read_text(encoding="utf-8").splitlines()
    return TypeAdapter(list[LabelledEmail]).validate_python([json.loads(line) for line in lines])


def measure(
    emails: Sequence[LabelledEmail], classify: Classifier, threshold: float, *, full: bool
) -> Report:
    """Ask `classify` about every email and score the answers. `full`: see ai_text.

    The first email goes alone. If that call fails, the model name or the key is almost surely
    wrong, so the rest are not asked: at a free plan's pace they would take minutes to fail.
    """

    def ask(email: LabelledEmail) -> Answer | Exception:
        # Never saved: only so the model reads exactly what the sync would send it.
        stored = Email(body_text=email.body, snippet=make_snippet(email.body))
        try:
            return Answer(email, classify(email.subject, ai_text(stored, full=full)))
        except Exception as error:  # whatever went wrong, the other emails still count
            return error

    outcomes = [ask(email) for email in emails[:1]]
    if any(isinstance(outcome, Answer) for outcome in outcomes):
        with ThreadPoolExecutor(WORKERS) as pool:
            outcomes += pool.map(ask, emails[1:])

    report = Report(threshold)
    for email, outcome in zip(emails, outcomes, strict=False):  # shorter if it stopped early
        if isinstance(outcome, Answer):
            report.answers.append(outcome)
        else:
            report.failures.append((email.id, outcome))
    return report


def cost_in_dollars(report: Report, price: tuple[float, float]) -> float:
    per_input, per_output = price
    return (report.input_tokens * per_input + report.output_tokens * per_output) / 1_000_000


def settings_for(model: str, base: Settings = settings) -> Settings:
    """The app's settings with another model. The name says whose it is."""
    if model.startswith("gemini"):
        return base.model_copy(update={"ai_provider": "gemini", "gemini_model": model})
    if model.startswith("claude"):
        return base.model_copy(update={"ai_provider": "anthropic", "anthropic_model": model})
    raise ValueError(f"Unknown model '{model}': the name must start with claude or gemini.")

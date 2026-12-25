"""Tests for measuring the AI's accuracy. A stand-in answers: no test calls a real model."""

from collections import Counter

import pytest

from app.integrations.classifier import ClassificationResult, Classifier, TokenUsage
from app.models import EmailClassification as Label
from app.services.ai_accuracy import (
    LabelledEmail,
    cost_in_dollars,
    load_emails,
    measure,
    settings_for,
)


def email(label: Label, name: str = "one", body: str = "Hello") -> LabelledEmail:
    return LabelledEmail(id=name, language="en", label=label, subject=name, body=body)


def answers(label: Label, confidence: float) -> Classifier:
    usage = TokenUsage(model="stand-in", input_tokens=1000, output_tokens=50)
    return lambda subject, text: ClassificationResult(
        classification=label, confidence=confidence, usage=usage
    )


def test_a_confident_right_answer_counts_as_correct() -> None:
    report = measure([email(Label.OFFER)], answers(Label.OFFER, 0.9), threshold=0.8, full=False)

    assert (report.total, report.correct, report.review) == (1, 1, 0)
    assert report.wrong_changes == report.missed_news == []


def test_an_unsure_answer_goes_to_review_and_is_never_a_wrong_change() -> None:
    report = measure(
        [email(Label.REJECTION)], answers(Label.OFFER, 0.79), threshold=0.8, full=False
    )

    assert (report.correct, report.review) == (0, 1)
    assert report.wrong_changes == []
    assert len(report.other_mistakes) == 1


def test_a_confident_wrong_answer_that_changes_the_status_is_listed() -> None:
    report = measure(
        [email(Label.CONFIRMATION, "ack")], answers(Label.INTERVIEW_INVITE, 0.8), 0.8, full=False
    )

    assert [(a.email.id, a.result.classification) for a in report.wrong_changes] == [
        ("ack", Label.INTERVIEW_INVITE)
    ]


def test_real_news_confidently_called_nothing_is_missed_news() -> None:
    report = measure([email(Label.REJECTION)], answers(Label.OTHER, 0.95), 0.8, full=False)

    assert len(report.missed_news) == 1
    assert report.wrong_changes == report.other_mistakes == []


def test_mixing_up_two_labels_that_change_nothing_is_wrong_but_harmless() -> None:
    report = measure([email(Label.OTHER)], answers(Label.CONFIRMATION, 0.95), 0.8, full=False)

    assert report.correct == 0
    assert report.wrong_changes == report.missed_news == []


def test_an_email_the_api_failed_on_is_not_scored() -> None:
    def classify(subject: str, text: str) -> ClassificationResult:
        if subject == "broken":
            raise RuntimeError("503")
        return answers(Label.OTHER, 0.9)(subject, text)

    report = measure(
        [email(Label.OTHER, "fine"), email(Label.OTHER, "broken")], classify, 0.8, full=False
    )

    assert (report.total, report.correct) == (1, 1)
    assert [(name, str(error)) for name, error in report.failures] == [("broken", "503")]


def test_a_refused_first_call_stops_before_asking_about_the_rest() -> None:
    asked: list[str] = []

    def classify(subject: str, text: str) -> ClassificationResult:
        asked.append(subject)
        raise RuntimeError("no such model")

    report = measure([email(Label.OTHER, str(n)) for n in range(20)], classify, 0.8, full=False)

    assert asked == ["0"]
    assert [name for name, _ in report.failures] == ["0"]


def test_the_model_reads_as_much_of_the_email_as_in_the_app() -> None:
    seen: list[str] = []

    def classify(subject: str, text: str) -> ClassificationResult:
        seen.append(text)
        return answers(Label.OTHER, 0.9)(subject, text)

    long = [email(Label.OTHER, body="word " * 200)]
    measure(long, classify, 0.8, full=False)
    measure(long, classify, 0.8, full=True)

    assert [len(text) for text in seen] == [500, 999]


def test_tokens_are_added_up_and_priced_per_million() -> None:
    emails = [email(Label.OTHER, str(n)) for n in range(4)]
    report = measure(emails, answers(Label.OTHER, 0.9), 0.8, full=False)

    assert (report.input_tokens, report.output_tokens) == (4000, 200)
    # 4,000 at $0.50 and 200 at $10 per million: $0.002 + $0.002.
    assert cost_in_dollars(report, (0.5, 10.0)) == pytest.approx(0.004)


def test_the_model_name_picks_the_provider() -> None:
    gemini, claude = settings_for("gemini-x"), settings_for("claude-x")

    assert (gemini.ai_provider, gemini.gemini_model) == ("gemini", "gemini-x")
    assert (claude.ai_provider, claude.anthropic_model) == ("anthropic", "claude-x")
    with pytest.raises(ValueError, match="llama"):
        settings_for("llama-x")


def test_the_email_set_is_balanced_and_invented() -> None:
    emails = load_emails()

    assert len(emails) >= 100
    assert len({e.id for e in emails}) == len(emails)
    assert len({(e.subject, e.body) for e in emails}) == len(emails)
    assert min(Counter(e.label for e in emails).values()) >= 12
    assert set(Counter(e.label for e in emails)) == set(Label)
    for language in ("en", "es", "de"):
        labels = Counter(e.label for e in emails if e.language == language)
        assert set(labels) == set(Label), language
        assert min(labels.values()) >= 3, language

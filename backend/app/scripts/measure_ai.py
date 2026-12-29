"""Compare how well AI models sort job emails, on the invented emails in backend/evals/.

Usage:
    cd backend && uv run python -m app.scripts.measure_ai [MODEL ...] [--full | --snippet]
        [--threshold 0.8] [--per-minute 0]

    uv run python -m app.scripts.measure_ai gemini-3.1-flash-lite claude-haiku-5-5

Without a model it measures the one in .env. Each model needs its provider's key. This calls
the real API, so it costs a little money and never runs in CI. It doesn't use the database.
"""

import argparse
import logging
import sys

from app.config import settings
from app.integrations.classifier import ClassifierConfigError, make_classifier
from app.models import EmailClassification
from app.services.ai_accuracy import (
    PRICES,
    Answer,
    Report,
    cost_in_dollars,
    load_emails,
    measure,
    settings_for,
)


def share(part: int, whole: int) -> str:
    return f"{part}/{whole} ({part / whole:.0%})" if whole else "0/0"


def row(name: str, report: Report) -> str:
    return (
        f"  {name:<18}{share(report.correct, report.total):>15}{report.review:>9}"
        f"{len(report.wrong_changes):>15}{len(report.missed_news):>13}"
    )


def describe(answer: Answer) -> str:
    result = answer.result
    return (
        f"    {answer.email.id}: is {answer.email.label}, "
        f"said {result.classification} ({result.confidence:.2f})"
    )


def show(model: str, report: Report) -> None:
    print(f"\n{model}")
    if report.failures:
        name, error = report.failures[0]
        if not report.answers:
            print(f"  Stopped, the first call failed: {error}")
            return
        print(f"  Not scored, the API failed: {len(report.failures)}. First: {name}: {error}")
    print(f"  {'':<18}{'correct':>15}{'review':>9}{'wrong change':>15}{'missed news':>13}")
    for label in EmailClassification:
        print(row(label, report.only(label)))
    print(row("All", report))
    price = PRICES.get(model)
    cost = "price not known"
    if price:
        dollars = cost_in_dollars(report, price)
        cost = f"${dollars:.4f}, or ${dollars / report.total * 1000:.2f} per 1,000 emails"
    print(f"  Tokens: {report.input_tokens:,} in, {report.output_tokens:,} out ({cost})")
    for title, answers in (
        ("Wrong change (a status would change without asking)", report.wrong_changes),
        ("Missed news (nobody would be told)", report.missed_news),
        ("Other mistakes (unsure, or no status would change)", report.other_mistakes),
    ):
        if answers:
            print(f"  {title}:")
            print("\n".join(map(describe, answers)))


def main() -> int:
    parser = argparse.ArgumentParser(description="Compare how well AI models sort job emails.")
    in_use = settings.gemini_model if settings.ai_provider == "gemini" else settings.anthropic_model
    parser.add_argument("models", nargs="*", metavar="MODEL", default=[in_use])
    text = parser.add_mutually_exclusive_group()
    text.add_argument("--full", action="store_true", help="give the AI the whole email")
    text.add_argument("--snippet", action="store_true", help="only the first 500 characters")
    parser.add_argument("--threshold", type=float, default=settings.classifier_confidence_threshold)
    parser.add_argument("--per-minute", type=int, default=settings.ai_requests_per_minute)
    args = parser.parse_args()
    logging.getLogger("app").setLevel(logging.ERROR)
    full = args.full or (settings.ai_reads_full_email and not args.snippet)

    # Every key is checked before the first call is paid for.
    try:
        classifiers = {
            model: make_classifier(
                settings_for(model).model_copy(update={"ai_requests_per_minute": args.per_minute})
            )
            for model in args.models
        }
    except (ClassifierConfigError, ValueError) as error:
        print(f"Stopped: {error}", file=sys.stderr)
        return 1

    emails = load_emails()
    reads = "the whole email" if full else "the first 500 characters"
    print(f"{len(emails)} invented emails. The AI reads {reads}. Sure from {args.threshold}.")
    failed = False
    for model, classify in classifiers.items():
        report = measure(emails, classify, args.threshold, full=full)
        show(model, report)
        failed = failed or bool(report.failures)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())

"""Links that all go through one tracking site are told apart by their words."""

from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Application, Company, Email, EmailClassification
from tests.conftest import default_user

TRACK = "https://u123.ct.sendgrid.example/ls/click?upn="


def links_of(client: TestClient, db: Session, body: str, urls: list[str]) -> list[str | None]:
    user = default_user(db).id
    company = Company(user_id=user, name="Nimbus Labs")
    db.add(company)
    db.flush()
    app = Application(
        user_id=user,
        company_id=company.id,
        position="Engineer",
        applied_at=datetime(2026, 12, 1).date(),
    )
    db.add(app)
    db.flush()
    db.add(
        Email(
            user_id=user,
            application_id=app.id,
            message_id="<m@example>",
            sender="Nimbus <no-reply@nimbus.example>",
            subject="Your interview",
            snippet="",
            body_text=body,
            links=urls,
            received_at=datetime(2026, 12, 2, tzinfo=UTC),
            classification=EmailClassification.OA_INVITE,
        )
    )
    db.commit()
    return [link["text"] for link in client.get(f"/applications/{app.id}/links").json()]


def test_tracked_links_are_named_and_not_repeated(client: TestClient, db_session: Session) -> None:
    body = (
        f"Hi Alex,\n\nStart the interview <{TRACK}a>\n\n"
        f"It takes 30 minutes. Here is a 4-minute walkthrough<{TRACK}b> of it.\n\n"
        f"Start the interview <{TRACK}c>\n\nBest,\nNimbus    [LinkedIn] <{TRACK}d>"
    )
    names = links_of(client, db_session, body, [f"{TRACK}{x}" for x in "abcd"])
    assert names == ["Start the interview", "Here is a 4-minute walkthrough"]


@pytest.mark.parametrize(
    "words",
    [
        "calendly.com/nimbus",  # says it goes somewhere it doesn't
        "https://nimbus.example/start",
        "[button.png]",
        "A line that goes on for so long that it is clearly a paragraph and not the name of a link",
        "",
    ],
)
def test_words_that_make_no_good_name(client: TestClient, db_session: Session, words: str) -> None:
    assert links_of(client, db_session, f"{words} <{TRACK}a>", [f"{TRACK}a"]) == [None]


def test_links_without_words_all_stay(client: TestClient, db_session: Session) -> None:
    urls = [f"{TRACK}a", f"{TRACK}b"]
    assert links_of(client, db_session, "Two links from an HTML email.", urls) == [None, None]

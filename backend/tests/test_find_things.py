"""Finding things again: the email behind a status, and one job among many."""

from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import (
    Application,
    ApplicationStatus,
    Company,
    Email,
    EmailClassification,
    EventSource,
    User,
)
from app.services.status_rules import change_status

NOW = datetime(2026, 12, 27, 16, tzinfo=UTC)


def add_email(db: Session, user: User, application: Application | None, subject: str) -> Email:
    email = Email(
        user_id=user.id,
        application=application,
        message_id=f"<{subject}@x>",
        sender="Ena - Acme <ena@acme.com>",
        subject=subject,
        snippet="The brief is attached as a PDF.",
        received_at=NOW,
        classification=EmailClassification.OA_INVITE,
    )
    db.add(email)
    db.flush()
    return email


def test_an_application_lists_its_emails_newest_first(
    client: TestClient, db_session: Session, user: User, application: Application
) -> None:
    older = add_email(db_session, user, application, "We received it")
    older.received_at = NOW - timedelta(days=1)
    add_email(db_session, user, application, "Next steps")
    add_email(db_session, user, None, "Somebody else")
    db_session.commit()
    emails = client.get(f"/applications/{application.id}/emails").json()
    assert [email["subject"] for email in emails] == ["Next steps", "We received it"]
    assert emails[0]["sender"] == "Ena - Acme <ena@acme.com>"


def test_the_history_says_which_email_changed_the_status(
    client: TestClient, db_session: Session, user: User, application: Application
) -> None:
    email = add_email(db_session, user, application, "Next steps")
    event = change_status(
        db_session, application, ApplicationStatus.OA, EventSource.EMAIL, occurred_at=NOW
    )
    event.email_id = email.id
    db_session.commit()
    (shown,) = client.get(f"/applications/{application.id}/events").json()
    assert shown["email_id"] == email.id


def test_someone_elses_emails_are_not_found(
    client: TestClient, db_session: Session, other_user: User, application: Application
) -> None:
    application.user_id = other_user.id
    db_session.commit()
    assert client.get(f"/applications/{application.id}/emails").status_code == 404


@pytest.fixture
def jobs(db_session: Session, user: User) -> None:
    for company, position in [
        ("Spotter AI", "Fullstack Engineer"),
        ("Twitch", "Software Engineer, Ads"),
        ("Twitch", "Software Engineer, Payments"),
        ("100% Remote_Co", "Designer"),
    ]:
        row = db_session.query(Company).filter_by(user_id=user.id, name=company).first()
        db_session.add(
            Application(
                user_id=user.id,
                company=row or Company(name=company, user_id=user.id),
                position=position,
                applied_at=date(2026, 12, 1),
            )
        )
        db_session.flush()
    db_session.commit()


@pytest.mark.parametrize(
    ("typed", "found"),
    [
        ("spot", {"Fullstack Engineer"}),
        ("PAYMENTS", {"Software Engineer, Payments"}),
        # Words in any order, some in the company and some in the role.
        ("ads twitch", {"Software Engineer, Ads"}),
        ("twitch", {"Software Engineer, Ads", "Software Engineer, Payments"}),
        ("nothing", set()),
        # Characters that mean something to SQL are only characters here.
        ("100%", {"Designer"}),
        ("%", {"Designer"}),
        ("remote_co", {"Designer"}),
        ("\\", set()),
    ],
)
@pytest.mark.usefixtures("jobs")
def test_search_by_company_or_role(client: TestClient, typed: str, found: set[str]) -> None:
    page = client.get("/applications", params={"q": typed}).json()
    assert {item["position"] for item in page["items"]} == found
    assert page["total"] == len(found)


@pytest.mark.usefixtures("jobs")
def test_an_empty_search_is_no_search_and_it_works_with_every_sort(client: TestClient) -> None:
    assert client.get("/applications", params={"q": "  "}).json()["total"] == 4
    for sort in ("applied_at", "-applied_at", "-last_activity_at", "company"):
        found = client.get("/applications", params={"q": "twitch", "sort": sort})
        assert (found.status_code, found.json()["total"]) == (200, 2)

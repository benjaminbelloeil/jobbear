"""Who to write to about an application: GET /applications/{id}/contact."""

from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import (
    Application,
    ApplicationStatus,
    Company,
    Email,
    EventSource,
    StatusEvent,
    User,
)

FIRST = datetime(2026, 12, 1, 9, tzinfo=UTC)


@pytest.fixture
def application(db_session: Session, user: User) -> Application:
    row = Application(
        user_id=user.id,
        company=Company(user_id=user.id, name="Nimbus Labs", domain="nimbus.example"),
        position="Backend Engineer",
        applied_at=date(2026, 12, 1),
    )
    db_session.add(row)
    db_session.commit()
    return row


def receive(
    db: Session, application: Application, sender: str, reply_to: str | None = None, day: int = 0
) -> None:
    db.add(
        Email(
            user_id=application.user_id,
            application_id=application.id,
            message_id=f"<{sender}-{day}@test>",
            sender=sender,
            reply_to=reply_to,
            subject="Your application",
            received_at=FIRST + timedelta(days=day),
        )
    )
    db.commit()


def contact(client: TestClient, application: Application) -> str | None:
    response = client.get(f"/applications/{application.id}/contact")
    assert response.status_code == 200
    address: str | None = response.json()["address"]
    return address


def test_the_person_who_wrote_last(
    client: TestClient, db_session: Session, application: Application
) -> None:
    receive(db_session, application, "Ana <Ana@nimbus.example>", day=2)
    receive(db_session, application, "Talent <talent@nimbus.example>", day=1)
    assert contact(client, application) == "ana@nimbus.example"


def test_an_automatic_email_does_not_hide_the_person(
    client: TestClient, db_session: Session, application: Application
) -> None:
    receive(db_session, application, "ana@nimbus.example", day=1)
    receive(db_session, application, "no-reply@nimbus.example", day=2)
    assert contact(client, application) == "ana@nimbus.example"


def test_a_hiring_tool_replies_to_the_recruiter(
    client: TestClient, db_session: Session, application: Application
) -> None:
    receive(db_session, application, "no-reply@greenhouse.io", "Ana <ana@nimbus.example>")
    assert contact(client, application) == "ana@nimbus.example"


@pytest.mark.parametrize(
    ("sender", "reply_to"),
    [
        ("no-reply@nimbus.example", None),
        ("careers.noreply@nimbus.example", None),
        ("do_not_reply@nimbus.example", None),
        ("notifications@nimbus.example", None),
        ("nimbus@myworkday.com", None),
        ("invites@hackerrank.com", None),
        # The sender can write anything in Reply-To, so only the company's own domain counts.
        ("no-reply@greenhouse.io", "someone@elsewhere.example"),
        # Not someone who would write about this application.
        ("recruiter@stranger.example", None),
        ("recruiter@stranger.example", "ana@nimbus.example"),
        ("not an address", None),
    ],
)
def test_nobody_to_write_to(
    client: TestClient,
    db_session: Session,
    application: Application,
    sender: str,
    reply_to: str | None,
) -> None:
    receive(db_session, application, sender, reply_to)
    assert contact(client, application) is None


@pytest.mark.parametrize(
    ("sender", "reply_to"),
    [
        ("ana@nimbus.attacker.example", None),
        ("no-reply@greenhouse.io", "ana@nimbus.attacker.example"),
    ],
)
def test_a_company_name_in_the_address_proves_nothing(
    client: TestClient,
    db_session: Session,
    application: Application,
    sender: str,
    reply_to: str | None,
) -> None:
    application.company.domain = None
    receive(db_session, application, sender, reply_to)
    assert contact(client, application) is None


def test_a_sender_you_confirmed_needs_no_saved_domain(
    client: TestClient, db_session: Session, application: Application
) -> None:
    application.company.domain = None
    receive(db_session, application, "ana@nimbus.example")
    assert contact(client, application) is None
    application.emails[0].reviewed_at = FIRST
    db_session.commit()
    assert contact(client, application) == "ana@nimbus.example"


def test_adding_the_application_does_not_make_its_sender_trusted(
    client: TestClient, db_session: Session, application: Application
) -> None:
    application.company.domain = None
    receive(db_session, application, "ana@nimbus.attacker.example")
    receive(db_session, application, "ana@nimbus.attacker.example", day=1)
    application.status_events.append(
        StatusEvent(
            from_status=None,
            to_status=ApplicationStatus.APPLIED,
            source=EventSource.EMAIL,
            occurred_at=FIRST,
            email_id=application.emails[0].id,
        )
    )
    db_session.commit()
    assert contact(client, application) is None


def test_no_emails_yet(client: TestClient, application: Application) -> None:
    assert contact(client, application) is None


def test_only_your_own_applications(
    client: TestClient, db_session: Session, other_user: User, application: Application
) -> None:
    receive(db_session, application, "ana@nimbus.example")
    application.user_id = other_user.id
    db_session.commit()
    assert client.get(f"/applications/{application.id}/contact").status_code == 404

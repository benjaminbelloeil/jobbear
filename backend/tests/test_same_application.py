"""One job under two company names: an ad from an agency that hands over to the employer's site.

The agency's email links to jobs.employer.ai, then the employer writes from employer.ai. Names
can't connect them; the link and the role can.
"""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations.classifier import ClassificationResult
from app.models import Application, ApplicationStatus, Email, EmailClassification
from app.schemas.email import EmailSyncResult
from app.services.email_sync import sync_emails
from tests.conftest import default_user

NOW = datetime(2026, 12, 24, 15, tzinfo=UTC)
ROLE = "Associate Deployed Engineer (aFDE)"
LINK = "https://jobs.employer.ai/post/b1316606-46fb-4c3d-a4f9-5a2368e88d70"


def read(db: Session, email: Email, label: EmailClassification, company: str) -> EmailSyncResult:
    email.user_id = default_user(db).id
    db.add(email)
    db.commit()
    role = ROLE if ROLE in (email.body_text or "") else None
    result = ClassificationResult(
        classification=label, confidence=0.95, company_guess=company, position_guess=role
    )
    return sync_emails(db, lambda _s, _t: result, threshold=0.8, now=datetime.now(UTC))


def agency_email(link: str = LINK) -> Email:
    body = f"Your {ROLE} application is almost complete. Finish it here: {link}"
    return Email(
        message_id="<agency@x>",
        sender="Agency <notifications@agencymail.example>",
        subject="Next step",
        body_text=body,
        snippet=body,
        links=[link],
        received_at=NOW,
    )


def employer_email(sender: str = "support <support@employer.ai>", role: str = ROLE) -> Email:
    body = f"Thanks for applying to the {role} role through Employer."
    return Email(
        message_id="<employer@x>",
        sender=sender,
        subject="Your application is moving forward",
        body_text=body,
        snippet=body,
        links=[],
        received_at=NOW + timedelta(hours=1),
    )


def add(client: TestClient, email: Email, company: str = "Agency") -> int:
    # The user's own way of writing the role, a letter away from the emails'.
    body = {"company": company, "position": "Associate Deployed Engineer (FDE)"}
    added = client.post(f"/emails/{email.id}/application", json=body)
    application_id: int = added.json()["application_id"]
    return application_id


def test_the_employers_email_finds_the_application_added_from_the_agency(
    client: TestClient, db_session: Session
) -> None:
    first = agency_email()
    read(db_session, first, EmailClassification.CONFIRMATION, "Agency")
    application_id = add(client, first)

    invite = employer_email()
    read(db_session, invite, EmailClassification.OA_INVITE, "Employer")
    assert invite.application_id == application_id
    # The name is new, so the first time a person confirms the change.
    application = db_session.get_one(Application, application_id)
    assert application.status == ApplicationStatus.APPLIED
    (waiting,) = client.get("/emails/review").json()
    assert waiting["application_id"] == application_id


def test_a_sure_confirmation_from_the_employer_is_not_a_second_application(
    client: TestClient, db_session: Session
) -> None:
    first = agency_email()
    read(db_session, first, EmailClassification.CONFIRMATION, "Agency")
    application_id = add(client, first)
    result = read(db_session, employer_email(), EmailClassification.CONFIRMATION, "Employer")
    assert result.created == 0
    assert db_session.scalars(select(Application.id)).all() == [application_id]


def test_both_waiting_in_the_inbox_adding_one_suggests_it_for_the_other(
    client: TestClient, db_session: Session
) -> None:
    first, invite = agency_email(), employer_email()
    read(db_session, first, EmailClassification.CONFIRMATION, "Agency")
    read(db_session, invite, EmailClassification.OA_INVITE, "Employer")
    assert [e["suggested_application_id"] for e in client.get("/emails/review").json()] == [
        None,
        None,
    ]
    application_id = add(client, first)
    (waiting,) = client.get("/emails/review").json()
    assert (waiting["application_id"], waiting["suggested_application_id"]) == (
        None,
        application_id,
    )


def test_the_agencys_email_finds_the_application_the_employer_confirmed(
    client: TestClient, db_session: Session
) -> None:
    first = agency_email()
    read(db_session, first, EmailClassification.CONFIRMATION, "Agency")
    read(db_session, employer_email(), EmailClassification.CONFIRMATION, "Employer")
    (application_id,) = db_session.scalars(select(Application.id)).all()
    (waiting,) = client.get("/emails/review").json()
    assert (waiting["id"], waiting["suggested_application_id"]) == (first.id, application_id)


@pytest.mark.parametrize(
    ("link", "sender", "role"),
    [
        (LINK, "support <support@employer.ai>", "Data Analyst"),  # another role
        (LINK, "support <support@other.example>", ROLE),  # another site
        (LINK, "support <support@employer.ai.evil.example>", ROLE),
        # Many companies share these sites, so they say nothing about whose job it is.
        ("https://jobs.lever.co/agency/123", "Employer <no-reply@lever.co>", ROLE),
        ("https://www.linkedin.com/jobs/view/123/", "LinkedIn <jobs@linkedin.com>", ROLE),
    ],
)
def test_anything_less_does_not_connect_them(
    client: TestClient, db_session: Session, link: str, sender: str, role: str
) -> None:
    first = agency_email(link)
    read(db_session, first, EmailClassification.CONFIRMATION, "Agency")
    add(client, first)
    other = employer_email(sender, role)
    read(db_session, other, EmailClassification.OA_INVITE, "Employer")
    assert other.application_id is None
    (waiting,) = client.get("/emails/review").json()
    assert waiting["suggested_application_id"] is None

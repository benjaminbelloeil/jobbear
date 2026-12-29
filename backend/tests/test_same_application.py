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
from app.models import Application, ApplicationStatus, Company, Email, EmailClassification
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
    # Like the real AI: the role the email names, if it names one.
    role = next((r for r in (ROLE, "Data Analyst") if r in (email.body_text or "")), None)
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


HUB = "Talent Hub Team <notifications@mail.talenthub.example>"


def saved_from_hub(db: Session, company: str, role: str = "Fullstack Engineer") -> Application:
    user = default_user(db)
    application = Application(
        user_id=user.id,
        company=Company(name=company, user_id=user.id),
        position=role,
        job_url="https://app.talenthub.example/job/matches/8420",
        applied_at=NOW.date(),
    )
    db.add(application)
    db.commit()
    return application


def hub_email(sender: str = HUB) -> Email:
    """A hiring platform's no: it names neither the employer nor the role."""
    body = "Thanks for your interest in Talent Hub. We did not find a match at this time."
    return Email(
        message_id="<hub@x>",
        sender=sender,
        subject="Thanks for connecting with Talent Hub!",
        body_text=body,
        snippet=body,
        links=[],
        received_at=NOW,
    )


def test_a_platforms_email_without_a_role_suggests_the_one_job_saved_from_its_site(
    client: TestClient, db_session: Session
) -> None:
    application = saved_from_hub(db_session, "Skyways")
    email = hub_email()
    read(db_session, email, EmailClassification.REJECTION, "Talent Hub")
    # Only suggested: it may be about the profile there and not about this job.
    assert (email.application_id, application.status) == (None, ApplicationStatus.APPLIED)
    (waiting,) = client.get("/emails/review").json()
    assert waiting["suggested_application_id"] == application.id


@pytest.mark.parametrize("label", [EmailClassification.CONFIRMATION, EmailClassification.REJECTION])
def test_nothing_is_suggested_when_it_could_be_another_job(
    client: TestClient, db_session: Session, label: EmailClassification
) -> None:
    saved_from_hub(db_session, "Skyways")
    if label == EmailClassification.REJECTION:
        saved_from_hub(db_session, "Railways", "Data Engineer")
    # A confirmation without a role is most likely about an application not saved yet.
    read(db_session, hub_email(), label, "Talent Hub")
    (waiting,) = client.get("/emails/review").json()
    assert waiting["suggested_application_id"] is None


def test_a_role_that_is_not_the_saved_one_is_not_suggested(
    client: TestClient, db_session: Session
) -> None:
    saved_from_hub(db_session, "Skyways")
    email = hub_email()
    email.body_text = f"We won't move forward with you for {ROLE}."
    read(db_session, email, EmailClassification.REJECTION, "Talent Hub")
    (waiting,) = client.get("/emails/review").json()
    assert waiting["suggested_application_id"] is None

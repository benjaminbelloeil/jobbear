"""LinkedIn's own emails about an application, as they arrive forwarded from Outlook.

Easy Apply never leaves LinkedIn, so its "your application was sent to X" is often the only email
there is. Below the job come "similar jobs" from other companies, with links of the same shape.
"""

from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations.classifier import ClassificationResult
from app.models import (
    Application,
    ApplicationSource,
    ApplicationStatus,
    Email,
    EmailClassification,
)
from app.schemas.email import InboundEmail
from app.services.email_intake import store_inbound_email
from app.services.email_sync import sync_emails
from tests.conftest import default_user

FORWARD = """________________________________
From: LinkedIn <jobs-noreply@linkedin.com>
Sent: Friday, December 25, 2026 1:09 AM
To: Alex Doe <alex@outlook.example>
Subject: {subject}

[LinkedIn]<https://www.linkedin.com/comm/feed/?midToken=SECRET>
{body}

This email was intended for Alex Doe (Software Engineer)
You are receiving LinkedIn notification emails.
Unsubscribe<https://www.linkedin.com/comm/psettings/email-unsubscribe?midToken=SECRET>
"""
SIMILAR = """
View similar jobs you may be interested in
Junior Engineer<https://www.linkedin.com/comm/jobs/view/999999/?trk=similar>
Globex · Mexico City (Hybrid)
Easy Apply
"""


def sent(company: str = "Sur Labs", role: str = "Product Engineer", job: int = 4506172390) -> str:
    return f"""Your application was sent to {company}

{role}<https://www.linkedin.com/comm/jobs/view/{job}/?midToken=SECRET>
{company} · Mexico (Remote)
Applied on December 25, 2026

Now, take these next steps for more success
{SIMILAR}"""


def arrive(db: Session, subject: str, body: str, message_id: str = "<fw-1@outlook>") -> Email:
    email = store_inbound_email(
        db,
        InboundEmail(
            message_id=message_id,
            sender="Alex Doe <alex@outlook.example>",
            subject=f"FW: {subject}",
            received_at=datetime(2026, 12, 25, 7, 10, tzinfo=UTC),
            text=FORWARD.format(subject=subject, body=body),
        ),
        default_user(db).id,
    )
    assert email is not None
    return email


def read(
    db: Session,
    label: EmailClassification = EmailClassification.CONFIRMATION,
    company: str = "Sur Labs",
    role: str = "Product Engineer",
) -> None:
    result = ClassificationResult(
        classification=label,
        confidence=0.97,
        company_guess=company,
        position_guess=role,
        location_guess="Mexico (Remote)",
    )
    sync_emails(db, lambda _s, _t: result, threshold=0.85, now=datetime.now(UTC))


def applications(db: Session) -> list[Application]:
    return list(db.scalars(select(Application).order_by(Application.id)))


def test_easy_apply_adds_the_application(client: TestClient, db_session: Session) -> None:
    email = arrive(db_session, "Alex, your application was sent to Sur Labs", sent())
    read(db_session)

    assert email.sender == "LinkedIn <jobs-noreply@linkedin.com>"
    (application,) = applications(db_session)
    assert application.company.name == "Sur Labs"
    assert application.company.domain is None  # LinkedIn's domain is nobody's
    assert application.position == "Product Engineer"
    assert application.remote
    assert application.source == ApplicationSource.LINKEDIN
    assert application.job_url == "https://www.linkedin.com/jobs/view/4506172390/"
    links = client.get(f"/applications/{application.id}/links").json()
    assert [link["url"] for link in links] == [application.job_url]  # not the similar jobs
    assert client.get("/emails/review").json() == []


def test_a_rejection_through_linkedin_updates_it(client: TestClient, db_session: Session) -> None:
    arrive(db_session, "Alex, your application was sent to Sur Labs", sent())
    read(db_session)
    news = f"""Your update from Sur Labs
Product Engineer
Unfortunately, we will not be moving forward with your application.
Top jobs looking for your skills
{SIMILAR}"""
    subject = "Your application to Product Engineer at Sur Labs"
    arrive(db_session, subject, news, "<fw-2@outlook>")
    read(db_session, EmailClassification.REJECTION)

    (application,) = applications(db_session)
    assert application.status == ApplicationStatus.REJECTED


@pytest.mark.parametrize("label", [EmailClassification.CONFIRMATION, EmailClassification.OTHER])
def test_viewed_changes_nothing(
    client: TestClient, db_session: Session, label: EmailClassification
) -> None:
    arrive(db_session, "Alex, your application was sent to Sur Labs", sent())
    read(db_session)
    body = "Your application was viewed\nProduct Engineer\nSur Labs · Mexico\n" + SIMILAR
    viewed = arrive(db_session, "Your application was viewed by Sur Labs", body, "<fw-2@outlook>")
    read(db_session, label)

    (application,) = applications(db_session)
    assert application.status == ApplicationStatus.APPLIED
    assert viewed.application_id == application.id

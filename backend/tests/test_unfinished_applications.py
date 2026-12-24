"""Emails that say an application was started but never sent: "complete your application".

They read like a confirmation, so the danger is an application marked as sent that the company
never got. They always wait in the Inbox, with the link to finish.
"""

from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations.classifier import ClassificationResult
from app.models import Application, Email, EmailClassification
from app.services.email_applications import is_unfinished
from app.services.email_links import finish_link
from app.services.email_sync import sync_emails
from tests.conftest import default_user

FINISH = "https://jobs.example.ai/post/b1316606-46fb-4c3d-a4f9-5a2368e88d70?utm_source=x"
# The shape of a real one: a LinkedIn ad that hands over to a hiring tool.
BODY = """Hi Sam,

Thank you for your interest in Associate Engineer. Your application is almost complete.

Applications for this role take place on the official careers site. To move your profile into \
the hiring queue, please finalize your submission below:

Complete your application here: https://jobs.example.ai/post/b1316606

  1.  The link above opens the exact role you selected.
  2.  Once submitted, your application goes straight to the hiring team for review.

Thanks,
Nimbus Team"""


def make(body: str, subject: str = "Your application", links: list[str] | None = None) -> Email:
    return Email(
        message_id="<unfinished@example.com>",
        sender="Nimbus <jobs@nimbus.example>",
        subject=subject,
        snippet=body[:500],
        body_text=body,
        links=links or [],
        received_at=datetime(2026, 12, 24, 15, tzinfo=UTC),
    )


def sync(db: Session, label: EmailClassification = EmailClassification.CONFIRMATION) -> Email:
    """Store the email and let a very sure AI read it."""
    email = make(BODY, links=["http://ads.example/more-jobs", FINISH])
    email.user_id = default_user(db).id
    db.add(email)
    db.commit()
    result = ClassificationResult(
        classification=label,
        confidence=1.0,
        company_guess="Nimbus",
        position_guess="Associate Engineer",
    )
    sync_emails(db, lambda _s, _t: result, threshold=0.8, now=datetime.now(UTC))
    return email


@pytest.mark.parametrize(
    "text",
    [
        BODY,
        "Your application is incomplete.",
        "Your application for Data Engineer is not yet complete.",
        "You haven't finished your application for the Data Engineer role.",
        "You haven\u2019t submitted your application yet.",
        "You started an application but did not submit it. Please complete your application.",
        "Pick up where you left off and finish your Data Engineer application.",
        "Please finish the application for this role within 7 days.",
        "Don't forget to complete your application!",
        "Tu solicitud est\u00e1 incompleta. Completa tu solicitud aqu\u00ed.",
        "Votre candidature est incompl\u00e8te.",
        "Bitte schlie\u00dfen Sie Ihre Bewerbung ab.",
    ],
)
def test_says_the_application_is_not_sent_yet(text: str) -> None:
    assert is_unfinished(make(text))


def test_the_subject_alone_can_say_it() -> None:
    assert is_unfinished(
        make("See below.", subject="Next step: Complete your Engineer application")
    )


@pytest.mark.parametrize(
    "text",
    [
        "Thank you for applying. We have received your application and will review it.",
        "Your application is complete. We will be in touch.",
        "Thank you for taking the time to complete your application.",
        "Thanks for choosing to complete your application with us!",
        "You have successfully submitted your application.",
        "Your application is in progress and our team is reviewing it.",
        "If you did not complete your application, you can ignore this email.",
        "Once you complete your application, our team reviews it.",
        "Please complete your assessment for the Data Engineer application.",
        "Complete your profile to hear about more jobs.",
        "To complete your application review, we may contact your references.",
        "Gracias por completar tu solicitud. La hemos recibido.",
    ],
)
def test_an_ordinary_confirmation_is_not_unfinished(text: str) -> None:
    assert not is_unfinished(make(text))


@pytest.mark.parametrize("label", [EmailClassification.CONFIRMATION, EmailClassification.OTHER])
def test_it_waits_in_the_inbox_with_the_link_however_sure_the_ai_is(
    client: TestClient, db_session: Session, label: EmailClassification
) -> None:
    sync(db_session, label)
    assert db_session.scalars(select(Application)).all() == []
    (email,) = client.get("/emails/review").json()
    assert email["unfinished"] is True
    assert email["finish_url"] == FINISH


def test_once_added_the_application_keeps_the_link(client: TestClient, db_session: Session) -> None:
    email = sync(db_session)
    added = client.post(
        f"/emails/{email.id}/application",
        json={"company": "Nimbus", "position": "Associate Engineer", "applied_at": "2026-12-25"},
    ).json()
    links = client.get(f"/applications/{added['application_id']}/links").json()
    assert [(link["kind"], link["url"]) for link in links] == [("APPLICATION", FINISH)]
    assert client.get("/emails/review").json() == []


@pytest.mark.parametrize(
    ("links", "expected"),
    [
        (["http://ads.example/more-jobs", FINISH], FINISH),
        # Nothing about a job in the address: a word like "apply", then a hiring site.
        (["https://a.example/about", "https://a.example/apply/x"], "https://a.example/apply/x"),
        (
            ["https://nimbus.wd3.myworkdayjobs.com/Careers/userHome/", "https://a.example/privacy"],
            "https://nimbus.wd3.myworkdayjobs.com/Careers/userHome/",
        ),
        (["https://a.example/x7f"], "https://a.example/x7f"),
        # Two pages and nothing to tell them apart: no link is better than a wrong one.
        (["https://a.example/one", "https://b.example/two"], None),
        (["https://www.linkedin.com/company/nimbus"], None),
        ([], None),
    ],
)
def test_which_link_finishes_the_application(links: list[str], expected: str | None) -> None:
    assert finish_link(make(BODY, links=links)) == expected


def test_an_ordinary_email_offers_no_finish_link() -> None:
    assert finish_link(make("We have received your application.", links=[FINISH])) is None

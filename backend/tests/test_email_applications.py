"""An application confirmation becomes an application by itself (services.email_applications)."""

from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations.classifier import ClassificationResult, Classifier
from app.models import (
    Application,
    ApplicationSource,
    ApplicationStatus,
    Company,
    Email,
    EmailClassification,
    EventSource,
    User,
)
from app.schemas.email import EmailSyncResult
from app.services.email_sync import sync_emails
from app.services.review_queue import list_review_queue
from tests.conftest import default_user

NOW = datetime(2026, 12, 23, 12, 0, tzinfo=UTC)
RECEIVED = NOW - timedelta(minutes=2)
BODY = (
    "Hi Sam, thank you for applying to the Backend Engineer role at Nimbus Labs in Zurich. "
    "We will review your application and get back to you."
)


def store(
    db: Session,
    *,
    subject: str = "Thank you for applying to Nimbus Labs",
    sender: str = "Nimbus Labs <no-reply@greenhouse.io>",
    body: str = BODY,
    links: list[str] | None = None,
    message_id: str = "<confirm-1@example.com>",
    received_at: datetime = RECEIVED,
) -> Email:
    email = Email(
        user_id=default_user(db).id,
        message_id=message_id,
        sender=sender,
        subject=subject,
        snippet=body[:500],
        body_text=body,
        links=links or [],
        received_at=received_at,
    )
    db.add(email)
    db.commit()
    return email


def says(
    label: EmailClassification = EmailClassification.CONFIRMATION,
    confidence: float = 0.97,
    company: str | None = "Nimbus Labs",
    position: str | None = "Backend Engineer",
    location: str | None = "Zurich",
) -> Classifier:
    return lambda _subject, _snippet: ClassificationResult(
        classification=label,
        confidence=confidence,
        company_guess=company,
        position_guess=position,
        location_guess=location,
    )


def run(db: Session, classify: Classifier) -> EmailSyncResult:
    return sync_emails(db, classify, threshold=0.8, now=NOW)


def applications(db: Session) -> list[Application]:
    return list(db.scalars(select(Application).order_by(Application.id)))


def track(
    db: Session,
    position: str,
    *,
    name: str = "Nimbus Labs",
    status: ApplicationStatus = ApplicationStatus.APPLIED,
) -> Application:
    user_id = default_user(db).id
    company = db.scalar(select(Company).where(Company.name == name)) or Company(
        name=name, user_id=user_id
    )
    application = Application(
        user_id=user_id,
        company=company,
        position=position,
        applied_at=date(2026, 12, 1),
        status=status,
    )
    db.add(application)
    db.commit()
    return application


def test_a_confirmation_adds_the_application_and_skips_the_inbox(db_session: Session) -> None:
    posting = "https://job-boards.greenhouse.io/nimbus/jobs/4412"
    email = store(db_session, links=["https://nimbus.example/about", posting])

    result = run(db_session, says())

    (application,) = applications(db_session)
    assert (result.created, result.matched, result.needs_review) == (1, 1, 0)
    assert application.company.name == "Nimbus Labs"
    assert application.position == "Backend Engineer"
    assert application.location == "Zurich"
    assert application.job_url == posting
    assert application.source == ApplicationSource.ATS
    assert application.status == ApplicationStatus.APPLIED
    assert application.applied_at == RECEIVED.date()
    assert application.last_activity_at == RECEIVED
    (event,) = application.status_events
    assert (event.from_status, event.to_status) == (None, ApplicationStatus.APPLIED)
    assert (event.source, event.email_id) == (EventSource.EMAIL, email.id)
    assert email.application_id == application.id
    assert list_review_queue(db_session, email.user_id) == []


def test_the_next_email_finds_the_application_that_was_added(db_session: Session) -> None:
    store(db_session)
    run(db_session, says())
    store(
        db_session,
        subject="Nimbus Labs: your interview",
        message_id="<invite@example.com>",
        received_at=RECEIVED + timedelta(minutes=1),
    )

    run(db_session, says(EmailClassification.INTERVIEW_INVITE))

    (application,) = applications(db_session)
    assert application.status == ApplicationStatus.INTERVIEWING


def test_two_confirmations_for_one_role_add_it_once(db_session: Session) -> None:
    store(db_session)
    store(db_session, message_id="<confirm-2@example.com>")

    assert run(db_session, says()).created == 1
    assert len(applications(db_session)) == 1


@pytest.mark.parametrize(
    ("second", "added", "asked"),
    [
        ("Backend Engineer", 1, 0),
        ("Engineer, Backend", 1, 0),
        ("Engineer, Enterprise Backend Platform", 2, 0),  # every word of the first, another job
        ("Senior Backend Engineer", 2, 0),
        ("Backend Engineer, Payments", 1, 1),  # the same one written in full? ask
    ],
)
def test_two_confirmations_from_one_sender(
    db_session: Session, second: str, added: int, asked: int
) -> None:
    store(db_session)
    run(db_session, says())
    body = f"Hi Sam, thank you for applying to the {second} role at Nimbus Labs."
    email = store(db_session, message_id="<confirm-2@example.com>", body=body)

    run(db_session, says(position=second))

    assert len(applications(db_session)) == added
    assert len(list_review_queue(db_session, email.user_id)) == asked


def test_the_exact_title_wins_over_one_that_only_starts_the_same(db_session: Session) -> None:
    """Amazon: "Software Development Engineer" and "Software Development Engineer, ROBOTICS"."""
    titles = ["Backend Engineer, Payments", "Engineer, Enterprise Backend", "Backend Engineer"]
    for number, title in enumerate([titles[0], titles[1], titles[0], titles[1]]):
        body = f"Hi Sam, thank you for applying to the {title} role at Nimbus Labs."
        store(db_session, message_id=f"<{number}@example.com>", body=body)
        run(db_session, says(position=title))
    assert [app.position for app in applications(db_session)] == titles[:2]
    assert list_review_queue(db_session, default_user(db_session).id) == []

    track(db_session, titles[2])
    email = store(db_session, message_id="<last@example.com>", body=body)
    run(db_session, says(position=titles[1]))
    assert email.application is not None
    assert email.application.position == titles[1]


def test_a_job_board_and_the_company_may_write_one_role_differently(db_session: Session) -> None:
    store(db_session, sender="LinkedIn <jobs-noreply@linkedin.com>")
    run(db_session, says())
    title = "Senior Backend Engineer"
    body = f"Thank you for applying to the {title} role at Nimbus Labs."
    store(db_session, message_id="<confirm-2@example.com>", body=body)

    run(db_session, says(position=title))

    assert len(applications(db_session)) == 1


def test_an_application_added_by_hand_is_linked_not_repeated(db_session: Session) -> None:
    mine = track(db_session, "Backend Engineer (Python)")
    email = store(db_session)

    assert run(db_session, says()).created == 0
    assert email.application_id == mine.id
    assert len(applications(db_session)) == 1


def test_another_role_at_a_tracked_company_asks_instead_of_guessing(db_session: Session) -> None:
    track(db_session, "Data Analyst")
    email = store(db_session)

    assert run(db_session, says()).needs_review == 1
    assert email.application_id is None
    assert (email.company_guess, email.position_guess) == ("Nimbus Labs", "Backend Engineer")
    assert list_review_queue(db_session, email.user_id) == [email]


def test_the_role_picks_between_two_open_applications(db_session: Session) -> None:
    track(db_session, "Data Analyst")
    backend = track(db_session, "Backend Engineer")
    email = store(db_session)

    run(db_session, says())
    assert email.application_id == backend.id


def test_applying_again_after_a_rejection_is_a_new_application(db_session: Session) -> None:
    track(db_session, "Backend Engineer", status=ApplicationStatus.REJECTED)
    store(db_session)

    assert run(db_session, says()).created == 1
    assert len(db_session.scalars(select(Company)).all()) == 1


@pytest.mark.parametrize(
    "classify",
    [
        says(confidence=0.5),
        says(position=None),
        says(company=None),
        says(position="Chief Astronaut"),  # not in the email: made up
        says(company="Globex"),  # not in the email either
        says(EmailClassification.INTERVIEW_INVITE),  # maybe a recruiter you never applied to
    ],
)
def test_anything_less_than_plain_waits_in_the_inbox(
    db_session: Session, classify: Classifier
) -> None:
    store(db_session)
    result = run(db_session, classify)
    assert (result.created, result.needs_review) == (0, 1)
    assert applications(db_session) == []


@pytest.mark.parametrize(
    ("sender", "source", "domain"),
    [
        ("LinkedIn <jobs-noreply@linkedin.com>", ApplicationSource.LINKEDIN, None),
        ("Indeed <apply@indeed.com>", ApplicationSource.OTHER, None),
        (
            "Nimbus Labs <jobs@mail.nimbuslabs.com>",
            ApplicationSource.COMPANY_SITE,
            "nimbuslabs.com",
        ),
        ("Sam <sam@gmail.com>", ApplicationSource.COMPANY_SITE, None),
        ("jobs@mail.nimbuslabs.co.uk", ApplicationSource.COMPANY_SITE, "nimbuslabs.co.uk"),
        # Anyone can put a company's name in front of their own domain.
        ("jobs@nimbuslabs.attacker.example", ApplicationSource.COMPANY_SITE, None),
    ],
)
def test_source_and_company_domain_come_from_the_sender(
    db_session: Session, sender: str, source: ApplicationSource, domain: str | None
) -> None:
    store(db_session, sender=sender)
    run(db_session, says())
    (application,) = applications(db_session)
    assert application.source == source
    # Only a domain that carries the company's name is kept: later emails match on it.
    assert application.company.domain == domain


def test_deleting_an_application_does_not_send_its_email_back_to_the_inbox(
    client: TestClient, db_session: Session
) -> None:
    email = store(db_session)
    run(db_session, says())
    (application,) = applications(db_session)

    assert client.delete(f"/applications/{application.id}").status_code == 204
    db_session.expire_all()
    assert list_review_queue(db_session, email.user_id) == []


# --- "Add application" in the Inbox ---------------------------------------------------------


def test_add_application_from_the_inbox(client: TestClient, db_session: Session) -> None:
    email = store(db_session)
    run(db_session, says(EmailClassification.INTERVIEW_INVITE))

    response = client.post(
        f"/emails/{email.id}/application",
        json={
            "company": " Nimbus Labs ",
            "position": "Backend Engineer",
            "applied_at": "2026-12-10",
        },
    )

    assert response.status_code == 201
    (application,) = applications(db_session)
    assert response.json()["application_id"] == application.id
    assert application.applied_at == date(2026, 12, 10)
    # The email was an interview invite, so the new application is already there.
    assert application.status == ApplicationStatus.INTERVIEWING
    assert len(application.status_events) == 2
    assert list_review_queue(db_session, email.user_id) == []
    again = client.post(
        f"/emails/{email.id}/application", json={"company": "Nimbus Labs", "position": "X"}
    )
    assert again.status_code == 409


def test_add_application_needs_a_company_and_a_role(
    client: TestClient, db_session: Session
) -> None:
    email = store(db_session)
    response = client.post(
        f"/emails/{email.id}/application", json={"company": "  ", "position": "X"}
    )
    assert response.status_code == 422


# --- What the AI read decides which application, not only the sender ------------------------


def news(db: Session, body: str, *, sender: str = "Hiring <no-reply@ashbyhq.com>") -> Email:
    return store(db, subject="An update", sender=sender, body=body, message_id="<news@example.com>")


NO_FROM_NIMBUS = "Nimbus Labs will not move forward with your Backend Engineer application."


def test_the_company_the_ai_read_finds_the_application(db_session: Session) -> None:
    """Neither the sender nor the subject names the company, but the email does."""
    mine = track(db_session, "Backend Engineer")
    news(db_session, NO_FROM_NIMBUS)

    result = run(db_session, says(EmailClassification.REJECTION))
    assert (result.auto_updated, result.needs_review) == (1, 0)
    assert mine.status == ApplicationStatus.REJECTED


def test_a_company_the_email_does_not_name_changes_nothing(db_session: Session) -> None:
    mine = track(db_session, "Backend Engineer", name="Globex")
    news(db_session, NO_FROM_NIMBUS)

    result = run(db_session, says(EmailClassification.REJECTION, company="Globex"))
    assert (result.auto_updated, result.needs_review) == (0, 1)
    assert mine.status == ApplicationStatus.APPLIED


def test_the_role_the_ai_read_picks_between_two_applications(db_session: Session) -> None:
    analyst = track(db_session, "Data Analyst")
    backend = track(db_session, "Backend Engineer")
    news(db_session, NO_FROM_NIMBUS)

    run(db_session, says(EmailClassification.REJECTION))
    assert backend.status == ApplicationStatus.REJECTED
    assert analyst.status == ApplicationStatus.APPLIED


def test_a_rejection_for_another_role_never_closes_this_one(db_session: Session) -> None:
    analyst = track(db_session, "Data Analyst")
    news(db_session, NO_FROM_NIMBUS, sender="Nimbus Labs <no-reply@ashbyhq.com>")

    result = run(db_session, says(EmailClassification.REJECTION))
    assert analyst.status == ApplicationStatus.APPLIED
    assert (result.auto_updated, result.needs_review) == (0, 1)


@pytest.mark.parametrize(
    ("typed", "same"),
    [
        ("Backend Engineering Internship", True),
        ("Engineer Intern, Back-end", True),
        ("Sr. Backend Engineer Intern", True),
        ("Production Manager", False),
    ],
)
def test_one_role_written_two_ways(db_session: Session, typed: str, same: bool) -> None:
    mine = track(db_session, typed)
    news(db_session, "Nimbus Labs will not move forward: Backend Engineer Intern.")
    run(db_session, says(EmailClassification.REJECTION, position="Backend Engineer Intern"))
    assert (mine.status == ApplicationStatus.REJECTED) == same


def test_a_second_role_is_added_when_the_first_came_from_email(db_session: Session) -> None:
    """Both titles are the company's own words, so two titles are two applications."""
    store(db_session)
    run(db_session, says())
    store(
        db_session,
        body="We received your application for Data Analyst at Nimbus Labs.",
        message_id="<second@example.com>",
    )
    assert run(db_session, says(position="Data Analyst")).created == 1
    assert {app.position for app in applications(db_session)} == {
        "Backend Engineer",
        "Data Analyst",
    }


LONG = "Thank you for applying to the Backend Engineer role at Nimbus Labs. " + "We care. " * 60


@pytest.mark.parametrize(
    ("ending", "created"),
    [
        ("After careful review we will not be moving forward with your candidacy.", 0),
        ("We have decided to proceed with other candidates.", 0),
        ("Unfortunately, we have decided not to move forward at this time.", 0),
        ("We would love to invite you to a 45 minute interview.", 0),
        ("Please complete this Codility assessment within 5 days.", 0),
        ("Lamentablemente, decidimos avanzar con otros candidatos.", 0),
        # Said in many confirmations; neither is a rejection.
        ("If you are not selected for this position, keep an eye on our jobs page.", 1),
        ("If we see a fit, we will invite you to an interview.", 1),
        ("Unfortunately we can't answer every question by email.", 1),
    ],
)
def test_news_past_what_the_ai_reads_is_not_taken_for_a_confirmation(
    db_session: Session, ending: str, created: int
) -> None:
    store(db_session, body=LONG + ending)
    result = run(db_session, says())
    assert (result.created, result.needs_review) == (created, 1 - created)


# --- Links from an application's emails -----------------------------------------------------


def test_links_from_an_applications_emails(client: TestClient, db_session: Session) -> None:
    store(
        db_session,
        links=[
            "https://nimbus.example/",
            "https://www.linkedin.com/company/nimbus",
            "https://job-boards.greenhouse.io/nimbus/jobs/4412",
        ],
    )
    run(db_session, says())
    (application,) = applications(db_session)
    invite = store(
        db_session,
        subject="Nimbus Labs: your interview",
        message_id="<invite@example.com>",
        received_at=RECEIVED + timedelta(minutes=1),
        links=[
            "https://calendly.com/nimbus/screen",
            "https://calendly.com.evil.example/x",
            "https://nimbus.example/interview-guide",
            "https://www.hackerrank.com/tests/abc",
        ],
    )
    run(db_session, says(EmailClassification.INTERVIEW_INVITE))

    response = client.get(f"/applications/{application.id}/links")
    assert response.status_code == 200
    assert [(link["kind"], link["url"]) for link in response.json()] == [
        # Not the posting: the page shows it with the job's details.
        ("SCHEDULING", "https://calendly.com/nimbus/screen"),
        ("OTHER", "https://calendly.com.evil.example/x"),
        ("OTHER", "https://nimbus.example/interview-guide"),
        ("ASSESSMENT", "https://www.hackerrank.com/tests/abc"),
    ]
    assert response.json()[0]["sender"] == invite.sender


@pytest.mark.parametrize(
    ("link", "shown"),
    [
        # The hiring tool behind a LinkedIn ad: a site JobBear has never heard of.
        ("https://jobs.example.ai/post/b1316606-46fb-4c3d-a4f9-5a2368e88d70?utm_source=x", True),
        ("https://acme.wd3.myworkdayjobs.com/Careers/job/Berlin/Engineer_R-0012345", True),
        ("https://careers.example.com/openings/884213-backend-engineer", True),
        ("https://www.linkedin.com/jobs/view/4506172390/", True),
        ("https://acme.wd3.myworkdayjobs.com/Careers/userHome/", False),
        ("https://jobs.example.ai/privacy-policy", False),
        ("https://blog.example.com/post/20261224", False),
        ("https://www.linkedin.com/jobs/search/?currentJobId=4506172390", False),
        ("https://www.linkedin.com/company/12345678", False),
        ("https://linkedin.com.evil.example/in/sam", False),
    ],
)
def test_a_job_page_on_any_site_is_a_posting_link(
    client: TestClient, db_session: Session, link: str, shown: bool
) -> None:
    store(db_session, links=["https://nimbus.example/about", link])
    run(db_session, says())
    (application,) = applications(db_session)
    application.job_url = None  # else the page shows it with the job's details, not here
    db_session.commit()
    links = client.get(f"/applications/{application.id}/links").json()
    assert [(found["kind"], found["url"]) for found in links] == ([("POSTING", link)] * shown)


def test_a_linkedin_job_link_is_kept_without_its_tracking(
    client: TestClient, db_session: Session
) -> None:
    """LinkedIn's email links carry codes tied to the account, and more jobs follow the first."""
    store(
        db_session,
        sender="LinkedIn <jobs-noreply@linkedin.com>",
        links=[
            "https://www.linkedin.com/comm/jobs/view/4506172390/?midToken=SECRET&trk=eml",
            "https://www.linkedin.com/comm/jobs/view/999999999/?trk=similar",
        ],
    )
    run(db_session, says())
    (application,) = applications(db_session)
    clean = "https://www.linkedin.com/jobs/view/4506172390/"
    assert application.job_url == clean
    # The site doesn't let apps read a posting, so the text stays for the user to paste.
    assert application.posting_text is None
    # Shown with the job's details, so not among the links. Nor are the similar jobs.
    assert client.get(f"/applications/{application.id}/links").json() == []


def test_links_of_someone_elses_application_are_not_found(
    client: TestClient, db_session: Session, other_user: User
) -> None:
    theirs = Application(
        user_id=other_user.id,
        company=Company(name="Globex", user_id=other_user.id),
        position="X",
        applied_at=date(2026, 12, 1),
    )
    db_session.add(theirs)
    db_session.commit()
    assert client.get(f"/applications/{theirs.id}/links").status_code == 404


# --- Who wrote it ---------------------------------------------------------------------------

REJECTED = says(EmailClassification.REJECTION)


@pytest.mark.parametrize(
    ("sender", "domain", "applied"),
    [
        ("Nimbus <no-reply@greenhouse.io>", None, True),
        ("Nimbus <noreply@hackerrankforwork.com>", None, True),
        ("Dana <dana@mail.nimbuslabs.com>", None, True),
        ("Dana <dana@nimbus.io>", None, True),
        ("Dana <dana@careers.nimbus.io>", "nimbus.io", True),
        ("Nimbus Labs Recruiting <attacker@evil.example>", None, False),
        ("Nimbus Labs <hr@nimbus-careers.example>", "nimbus.io", False),
        ("Nimbus Labs <nimbuslabs@gmail.com>", None, False),
        ("Nimbus Labs <hr@greenhouse.io.evil.example>", None, False),
    ],
)
def test_only_a_known_sender_changes_a_status(
    db_session: Session, sender: str, domain: str | None, applied: bool
) -> None:
    application = track(db_session, "Backend Engineer")
    application.company.domain = domain
    db_session.commit()
    store(db_session, sender=sender, subject="Your application to Nimbus Labs")

    run(db_session, REJECTED)

    waiting = list_review_queue(db_session, default_user(db_session).id)
    expected = ApplicationStatus.REJECTED if applied else ApplicationStatus.APPLIED
    assert application.status == expected
    assert len(waiting) == (0 if applied else 1)


def test_a_sender_confirmed_once_is_known_from_then_on(db_session: Session) -> None:
    application = track(db_session, "Backend Engineer")
    first = store(db_session, sender="Kim <kim@agency.example>", message_id="<first@x>")
    first.application = application
    first.processed_at = first.reviewed_at = NOW
    store(db_session, sender="Lee <lee@agency.example>", message_id="<second@x>")

    run(db_session, REJECTED)

    assert application.status == ApplicationStatus.REJECTED


def test_a_confirmed_gmail_address_does_not_vouch_for_all_of_gmail(db_session: Session) -> None:
    application = track(db_session, "Backend Engineer")
    first = store(db_session, sender="Kim <kim@gmail.com>", message_id="<first@x>")
    first.application = application
    first.processed_at = first.reviewed_at = NOW
    store(db_session, sender="Nimbus Labs <evil@gmail.com>", message_id="<second@x>")

    run(db_session, REJECTED)

    assert application.status == ApplicationStatus.APPLIED

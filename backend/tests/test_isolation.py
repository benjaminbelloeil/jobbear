"""Two accounts, one server: nobody reaches anyone else's data through the API (6.8d).

Each test signs in as Bob (real JWTs, no override) and tries Alice's rows. Another user's
row must look exactly like a missing one (404), never 403, so ids can't be probed.
"""

from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import (
    Application,
    ApplicationStatus,
    CalendarEvent,
    CalendarEventKind,
    CalendarEventState,
    Company,
    Email,
    Resume,
    User,
)
from app.services.auth import create_access_token

NOW = datetime(2026, 12, 16, tzinfo=UTC)


@pytest.fixture(autouse=True)
def known_auth(auth_settings: None) -> None:
    """Known JWT secret, so the tokens below are valid."""


def headers(account: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(str(account.id))}"}


@pytest.fixture
def alice(db_session: Session) -> User:
    account = User(email="alice@example.com")
    db_session.add(account)
    db_session.commit()
    return account


@pytest.fixture
def bob(db_session: Session) -> User:
    account = User(email="bob@example.com")
    db_session.add(account)
    db_session.commit()
    return account


@pytest.fixture
def alices(db_session: Session, alice: User) -> dict[str, int]:
    """Alice's company, application and an email waiting in her inbox."""
    company = Company(name="Stripe", domain="stripe.com", user_id=alice.id)
    application = Application(
        user_id=alice.id, company=company, position="Engineer", applied_at=date(2026, 10, 1)
    )
    email = Email(
        user_id=alice.id,
        message_id="<alice-1@stripe.com>",
        sender="jobs@stripe.com",
        subject="Interview",
        received_at=NOW,
        processed_at=NOW,
    )
    resume = Resume(
        user_id=alice.id, name="Backend", file_name="cv.pdf", size_bytes=5, data=b"%PDF-"
    )
    event = CalendarEvent(
        user_id=alice.id,
        email=email,
        kind=CalendarEventKind.INTERVIEW,
        state=CalendarEventState.ON_CALENDAR,
        day=date(2026, 12, 20),
    )
    db_session.add_all([company, application, email, resume, event])
    db_session.commit()
    return {
        "company": company.id,
        "application": application.id,
        "email": email.id,
        "resume": resume.id,
        "event": event.id,
    }


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("GET", "/applications/{application}", None),
        ("PATCH", "/applications/{application}", {"position": "Hacked"}),
        ("DELETE", "/applications/{application}", None),
        ("POST", "/applications/{application}/status", {"to_status": "REJECTED"}),
        ("GET", "/applications/{application}/events", None),
        ("POST", "/applications/{application}/events/1/undo", None),
        ("GET", "/companies/{company}", None),
        ("PATCH", "/companies/{company}", {"name": "Hacked"}),
        ("DELETE", "/companies/{company}", None),
        ("POST", "/emails/{email}/apply", {"application_id": None}),
        ("POST", "/emails/{email}/dismiss", None),
        ("POST", "/emails/{email}/application", {"company": "X", "position": "Y"}),
        ("POST", "/calendar/{event}/confirm", {"day": "2026-12-21"}),
        ("POST", "/calendar/{event}/dismiss", None),
        ("PATCH", "/resumes/{resume}", None),
        ("GET", "/resumes/{resume}/file", None),
        ("DELETE", "/resumes/{resume}", None),
    ],
)
def test_another_users_rows_are_not_found(
    anon_client: TestClient,
    db_session: Session,
    bob: User,
    alices: dict[str, int],
    method: str,
    path: str,
    body: dict[str, object] | None,
) -> None:
    response = anon_client.request(method, path.format(**alices), json=body, headers=headers(bob))

    assert response.status_code == 404
    # And nothing of Alice's changed.
    db_session.expire_all()
    application = db_session.get(Application, alices["application"])
    assert application is not None
    assert application.position == "Engineer"
    assert application.status == ApplicationStatus.APPLIED
    company = db_session.get(Company, alices["company"])
    assert company is not None and company.name == "Stripe"
    email = db_session.get(Email, alices["email"])
    assert email is not None and email.reviewed_at is None


def test_lists_and_stats_show_only_your_own(
    anon_client: TestClient, bob: User, alices: dict[str, int]
) -> None:
    as_bob = headers(bob)
    assert anon_client.get("/applications", headers=as_bob).json()["total"] == 0
    assert anon_client.get("/companies", headers=as_bob).json() == []
    assert anon_client.get("/emails/review", headers=as_bob).json() == []
    assert anon_client.get("/stats/summary", headers=as_bob).json()["total"] == 0


def test_you_cannot_file_an_application_under_someone_elses_company(
    anon_client: TestClient, bob: User, alices: dict[str, int]
) -> None:
    response = anon_client.post(
        "/applications",
        json={
            "company_id": alices["company"],
            "position": "Engineer",
            "applied_at": "2026-12-01",
        },
        headers=headers(bob),
    )
    assert response.status_code == 404


def test_you_cannot_link_your_email_to_someone_elses_application(
    anon_client: TestClient, db_session: Session, bob: User, alices: dict[str, int]
) -> None:
    bobs_email = Email(
        user_id=bob.id,
        message_id="<bob-1@x>",
        sender="jobs@stripe.com",
        subject="Hi",
        received_at=NOW,
        processed_at=NOW,
    )
    db_session.add(bobs_email)
    db_session.commit()

    response = anon_client.post(
        f"/emails/{bobs_email.id}/apply",
        json={"application_id": alices["application"]},
        headers=headers(bob),
    )

    assert response.status_code == 404


def test_same_company_name_is_fine_for_two_users(
    anon_client: TestClient, bob: User, alices: dict[str, int]
) -> None:
    response = anon_client.post("/companies", json={"name": "Stripe"}, headers=headers(bob))
    assert response.status_code == 201


def test_preferences_are_per_user(anon_client: TestClient, alice: User, bob: User) -> None:
    anon_client.patch("/preferences", json={"weekly_goal": 7}, headers=headers(alice))
    assert anon_client.get("/preferences", headers=headers(alice)).json()["weekly_goal"] == 7
    assert (
        anon_client.get("/preferences", headers=headers(bob)).json()["weekly_goal_chosen"] is False
    )


def test_an_import_lands_in_your_own_account(
    anon_client: TestClient, bob: User, alices: dict[str, int]
) -> None:
    csv = b'Company,Position,Status,Application Date\nStripe,Engineer,Applied,"October 1, 2026"\n'
    response = anon_client.post(
        "/import/notion",
        params={"dry_run": "false"},
        files={"file": ("export.csv", csv, "text/csv")},
        headers=headers(bob),
    )

    # Alice already has this exact row; for Bob it's new, and it's his.
    assert response.json()["created"] == 1
    assert response.json()["companies_created"] == 1
    assert anon_client.get("/applications", headers=headers(bob)).json()["total"] == 1
    assert (
        anon_client.get("/applications", headers=headers(bob)).json()["items"][0]["company_id"]
        != alices["company"]
    )

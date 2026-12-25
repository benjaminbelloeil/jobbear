"""The browser extension: its key, finding a job already saved, and saving one."""

import hashlib
from datetime import UTC, date, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.integrations.classifier import ClassificationResult
from app.integrations.job_postings import Posting
from app.models import (
    Application,
    ApplicationSource,
    ApplicationStatus,
    Company,
    Email,
    EmailClassification,
    EventSource,
    ExtensionConnection,
    StatusEvent,
    User,
)
from app.schemas.email import InboundEmail
from app.services import extension
from app.services.auth import create_access_token
from app.services.email_intake import store_inbound_email
from app.services.email_sync import sync_emails

KEY = "a-long-random-key-made-by-the-extension"
KEY_HASH = hashlib.sha256(KEY.encode()).hexdigest()
LINKEDIN = "https://www.linkedin.com/jobs/view/42/"
JOB: dict[str, Any] = {
    "job_url": LINKEDIN,
    "company": "Acme",
    "position": "Backend Engineer",
    "location": "Zürich",
    "applied_at": "2026-12-24",
    "posting_text": "Build APIs.",
}


@pytest.fixture
def panel(anon_client: TestClient, auth_headers: dict[str, str]) -> TestClient:
    """The extension's panel: connected, and sending its own key instead of a sign-in token."""
    sent = {"key_hash": KEY_HASH}
    response = anon_client.post("/extension/connections", json=sent, headers=auth_headers)
    assert response.status_code == 201
    anon_client.headers["Authorization"] = f"Bearer {KEY}"
    return anon_client


def confirmation(db: Session, user: User, role: str = "Backend Engineer") -> Email:
    """ "We received your application" arrives and the sync reads it."""
    email = store_inbound_email(
        db,
        InboundEmail(
            message_id="<c1@acme>",
            sender="Acme Hiring <no-reply@greenhouse.io>",
            subject="Thank you for applying to Acme",
            received_at=datetime(2026, 12, 24, 12, tzinfo=UTC),
            text=f"We received your application for the {role} role at Acme.",
        ),
        user.id,
    )
    assert email is not None
    result = ClassificationResult(
        classification=EmailClassification.CONFIRMATION,
        confidence=0.97,
        company_guess="Acme",
        position_guess=role,
        location_guess=None,
    )
    sync_emails(db, lambda _s, _t: result, threshold=0.85, now=datetime.now(UTC))
    return email


def count(db: Session) -> int:
    return db.scalar(select(func.count()).select_from(Application)) or 0


# --- The key ---


def test_the_key_opens_only_the_extension_routes(panel: TestClient) -> None:
    assert panel.get("/extension/me").status_code == 200
    for path in ("/applications", "/account", "/emails/review", "/extension/connections"):
        assert panel.get(path).status_code == 401, path


def test_a_sign_in_token_is_not_a_key(
    anon_client: TestClient, auth_headers: dict[str, str]
) -> None:
    assert anon_client.get("/extension/me", headers=auth_headers).status_code == 401


def test_the_hash_is_not_the_key(panel: TestClient) -> None:
    """Someone who reads the database, or the Connect link, still can't get in."""
    headers = {"Authorization": f"Bearer {KEY_HASH}"}
    assert panel.get("/extension/me", headers=headers).status_code == 401


def test_disconnecting_from_the_extension(panel: TestClient) -> None:
    assert panel.delete("/extension/me").status_code == 204
    assert panel.get("/extension/me").status_code == 401


def test_disconnecting_from_the_website(panel: TestClient, auth_headers: dict[str, str]) -> None:
    (row,) = panel.get("/extension/connections", headers=auth_headers).json()
    assert set(row) == {"id", "created_at"}
    path = f"/extension/connections/{row['id']}"
    assert panel.delete(path, headers=auth_headers).status_code == 204
    assert panel.get("/extension/me").status_code == 401


def test_another_user_cannot_take_or_remove_a_connection(
    panel: TestClient, db_session: Session, other_user: User
) -> None:
    theirs = {"Authorization": f"Bearer {create_access_token(str(other_user.id))}"}
    sent = {"key_hash": KEY_HASH}
    assert panel.post("/extension/connections", json=sent, headers=theirs).status_code == 409
    row = db_session.scalars(select(ExtensionConnection)).one()
    path = f"/extension/connections/{row.id}"
    assert panel.delete(path, headers=theirs).status_code == 404
    assert panel.get("/extension/me").status_code == 200


def test_connecting_twice_is_one_connection_and_old_ones_go(
    client: TestClient, db_session: Session
) -> None:
    for number in range(extension.MAX_CONNECTIONS + 2):
        key_hash = hashlib.sha256(str(number).encode()).hexdigest()
        for _ in range(2):
            sent = {"key_hash": key_hash}
            assert client.post("/extension/connections", json=sent).status_code == 201
    rows = db_session.scalars(select(ExtensionConnection.key_hash)).all()
    assert len(rows) == extension.MAX_CONNECTIONS
    assert key_hash in rows


def test_an_extension_may_call_the_api_and_a_website_may_not(anon_client: TestClient) -> None:
    def allowed(origin: str) -> str | None:
        headers = {"Origin": origin, "Access-Control-Request-Method": "POST"}
        response = anon_client.options("/extension/check", headers=headers)
        return response.headers.get("access-control-allow-origin")

    extension_origin = f"chrome-extension://{'abcdefghijklmnop' * 2}"
    assert allowed(extension_origin) == extension_origin
    assert allowed("https://evil.example") is None
    assert allowed(f"{extension_origin}.evil.example") is None


# --- Saving ---


def test_saving_a_new_job(panel: TestClient, db_session: Session) -> None:
    response = panel.post("/extension/applications", json=JOB)

    assert response.status_code == 201
    assert response.json()["created"] is True
    saved = db_session.scalars(select(Application)).one()
    assert (saved.company.name, saved.position) == ("Acme", "Backend Engineer")
    assert saved.source == ApplicationSource.LINKEDIN
    assert saved.applied_at == date(2026, 12, 24)
    assert saved.posting_text == "Build APIs."
    assert saved.posting_saved_at is not None
    (event,) = saved.status_events
    assert (event.from_status, event.to_status) == (None, ApplicationStatus.APPLIED)
    assert event.source == EventSource.MANUAL


@pytest.mark.parametrize(
    ("link", "source"),
    [
        ("https://jobs.lever.co/acme/1", ApplicationSource.ATS),
        ("https://acme.com/careers/1", ApplicationSource.COMPANY_SITE),
        ("https://ch.indeed.com/viewjob?jk=1", ApplicationSource.OTHER),
        (None, ApplicationSource.OTHER),
    ],
)
def test_the_source_comes_from_the_link(
    panel: TestClient, db_session: Session, link: str | None, source: ApplicationSource
) -> None:
    assert panel.post("/extension/applications", json=JOB | {"job_url": link}).status_code == 201
    assert db_session.scalars(select(Application)).one().source == source


def test_a_script_link_is_refused(panel: TestClient) -> None:
    sent = JOB | {"job_url": "javascript:alert(1)"}
    assert panel.post("/extension/applications", json=sent).status_code == 422


# --- One job, one application, whichever comes first: the email or the click ---


def test_the_confirmation_email_attaches_to_the_saved_job(
    panel: TestClient, db_session: Session, user: User
) -> None:
    saved = panel.post("/extension/applications", json=JOB).json()
    email = confirmation(db_session, user)

    assert email.application_id == saved["id"]
    assert count(db_session) == 1


def test_the_email_attaches_when_the_role_is_written_differently(
    panel: TestClient, db_session: Session, user: User
) -> None:
    sent = JOB | {"position": "Senior Back-end Engineer (Python)"}
    saved = panel.post("/extension/applications", json=sent).json()

    assert confirmation(db_session, user, "Senior Backend Engineer").application_id == saved["id"]
    assert count(db_session) == 1


def test_saving_after_the_email_completes_the_same_application(
    panel: TestClient, db_session: Session, user: User
) -> None:
    """The panel was opened first, so it doesn't know what the email added meanwhile."""
    email = confirmation(db_session, user)
    assert email.application is not None
    answer = panel.post("/extension/applications", json=JOB).json()

    assert (answer["id"], answer["created"]) == (email.application_id, False)
    assert count(db_session) == 1
    assert email.application.posting_text == "Build APIs."
    assert email.application.job_url == LINKEDIN
    assert len(email.application.status_events) == 1


def test_completing_keeps_what_was_there(panel: TestClient, db_session: Session) -> None:
    panel.post("/extension/applications", json=JOB)
    again = JOB | {"posting_text": "Other text.", "location": "Bern", "applied_at": "2026-12-25"}
    assert panel.post("/extension/applications", json=again).json()["created"] is False

    saved = db_session.scalars(select(Application)).one()
    assert (saved.posting_text, saved.location) == ("Build APIs.", "Zürich")
    assert saved.applied_at == date(2026, 12, 24)


def test_the_user_can_say_it_is_another_job(panel: TestClient, db_session: Session) -> None:
    panel.post("/extension/applications", json=JOB)
    answer = panel.post("/extension/applications", json=JOB | {"separate": True}).json()
    assert answer["created"] is True
    assert count(db_session) == 2


def test_check_finds_the_job_by_link_or_by_name(panel: TestClient) -> None:
    saved = panel.post("/extension/applications", json=JOB).json()

    def check(**job: Any) -> Any:
        return panel.post("/extension/check", json=job).json()["saved"]

    assert (
        check(job_url="https://mx.linkedin.com/jobs/view/dev-at-acme-42?trk=x")["id"]
        == (saved["id"])
    )
    found = check(company="ACME, Inc.", position="Backend Engineer")
    assert (found["id"], found["has_posting"]) == (saved["id"], True)
    assert check(company="Acme", position="Designer") is None
    assert check(company="Acme") is None
    # The same role in another city is another LinkedIn job.
    other = "https://www.linkedin.com/jobs/view/43/"
    assert check(job_url=other, company="Acme", position="Backend Engineer") is None


def test_a_rejected_application_is_not_this_one(panel: TestClient, db_session: Session) -> None:
    """Applying again after a rejection is a new application."""
    panel.post("/extension/applications", json=JOB)
    db_session.scalars(select(Application)).one().status = ApplicationStatus.REJECTED
    db_session.flush()
    assert panel.post("/extension/applications", json=JOB).json()["created"] is True


def test_never_another_users_application(
    panel: TestClient, db_session: Session, other_user: User
) -> None:
    theirs = Application(
        user_id=other_user.id,
        company=Company(name="Acme", user_id=other_user.id),
        position="Backend Engineer",
        job_url=LINKEDIN,
        applied_at=date(2026, 12, 1),
    )
    db_session.add(theirs)
    db_session.flush()

    assert panel.post("/extension/check", json=JOB).json() == {"saved": None}
    sent = JOB | {"application_id": theirs.id}
    assert panel.post("/extension/applications", json=sent).status_code == 404


# --- The company's own job board ---


def test_the_description_comes_from_the_companys_site(
    panel: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    link = "https://jobs.lever.co/acme/1"
    asked: list[tuple[Any, ...]] = []

    def find(*args: Any, any_place: bool) -> tuple[Posting, str]:
        asked.append((*args, any_place))
        return Posting("Lever", "Acme", "Backend Engineer", "Zürich", False, "Build APIs."), link

    monkeypatch.setattr(extension, "find_posting", find)
    found = panel.post("/extension/posting", json=JOB | {"location": None}).json()

    assert asked == [("Acme", "Backend Engineer", None, True)]
    assert found == {
        "posting_text": "Build APIs.",
        "location": "Zürich",
        "remote": False,
        "source_url": link,
    }


def test_not_on_the_companys_site(panel: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(extension, "find_posting", lambda *_a, **_k: None)
    assert panel.post("/extension/posting", json=JOB).status_code == 404


# --- Undo: a click on the bear saves at once ---


def test_undo_takes_back_a_job_just_saved(panel: TestClient, db_session: Session) -> None:
    saved = panel.post("/extension/applications", json=JOB).json()
    path = f"/extension/applications/{saved['id']}"
    assert panel.delete(path).status_code == 204
    assert count(db_session) == 0
    assert panel.delete(path).status_code == 404


@pytest.mark.parametrize("since", ["an hour", "an email", "a new status", "a note"])
def test_no_undo_once_it_has_a_history(
    panel: TestClient, db_session: Session, user: User, since: str
) -> None:
    saved = panel.post("/extension/applications", json=JOB).json()
    application = db_session.get_one(Application, saved["id"])
    if since == "an hour":
        application.created_at -= extension.UNDO_WINDOW
    elif since == "an email":
        confirmation(db_session, user)
    elif since == "a new status":
        application.status_events.append(
            StatusEvent(
                from_status=ApplicationStatus.APPLIED,
                to_status=ApplicationStatus.OA,
                source=EventSource.MANUAL,
            )
        )
    else:
        application.notes = "Ask Ana"
    db_session.commit()
    db_session.expire_all()

    path = f"/extension/applications/{saved['id']}"
    assert panel.delete(path).status_code == 409
    assert panel.delete(f"{path}/posting").status_code == 409
    assert count(db_session) == 1


def test_a_wrong_description_is_removed_and_another_added(
    panel: TestClient, db_session: Session
) -> None:
    link = "https://jobs.lever.co/acme/1"
    saved = panel.post("/extension/applications", json=JOB | {"posting_source_url": link}).json()
    path = f"/extension/applications/{saved['id']}/posting"
    assert panel.delete(path).status_code == 204
    application = db_session.get_one(Application, saved["id"])
    assert application.posting_text is None
    assert application.posting_source_url is None

    more = JOB | {"application_id": saved["id"], "posting_text": "The right one."}
    assert panel.post("/extension/applications", json=more).json()["has_posting"] is True
    assert application.posting_text == "The right one."
    assert count(db_session) == 1


def test_never_undo_another_users_application(
    panel: TestClient, db_session: Session, other_user: User
) -> None:
    theirs = Application(
        user_id=other_user.id,
        company=Company(name="Acme", user_id=other_user.id),
        position="Backend Engineer",
        applied_at=date(2026, 12, 25),
    )
    db_session.add(theirs)
    db_session.commit()
    path = f"/extension/applications/{theirs.id}"
    assert panel.delete(path).status_code == 404
    assert panel.delete(f"{path}/posting").status_code == 404
    assert count(db_session) == 1

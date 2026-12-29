"""Finding who to write to when no email says: the posting, the website, and the user."""

from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.integrations.company_site import SiteAddress, SiteRefusedError
from app.models import Application, Company, Email, User
from app.services import contact
from app.services.ownership import get_owned


@pytest.fixture
def application(db_session: Session, user: User) -> Application:
    row = Application(
        user_id=user.id,
        company=Company(user_id=user.id, name="Nimbus Labs", website="https://nimbus.example"),
        position="Backend Engineer",
        applied_at=date(2026, 12, 1),
    )
    db_session.add(row)
    db_session.commit()
    return row


@pytest.fixture
def searched(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """The websites that were searched. The pretend one has careers@nimbus.example."""
    calls: list[str] = []

    def find(website: str) -> SiteAddress | None:
        calls.append(website)
        if website == "down.example":
            raise SiteRefusedError
        if website == "empty.example":
            return None
        return SiteAddress("careers@nimbus.example", "https://nimbus.example/careers")

    monkeypatch.setattr(contact, "find_address", find)
    return calls


def test_searches_the_website_once_and_keeps_the_address(
    client: TestClient, application: Application, searched: list[str]
) -> None:
    url = f"/applications/{application.id}/contact"
    assert client.get(url).json() == {
        "address": None,
        "source": None,
        "page": None,
        "can_search": True,
    }
    assert searched == []  # opening the page searches nothing by itself

    found = {
        "address": "careers@nimbus.example",
        "source": "WEBSITE",
        "page": "https://nimbus.example/careers",
        "can_search": False,
    }
    assert client.post(f"{url}/search").json() == found
    assert client.get(url).json() == found
    assert client.post(f"{url}/search").json() == found
    assert searched == ["nimbus.example"]


@pytest.mark.parametrize("website", ["empty.example", "down.example"])
def test_a_website_without_an_address_is_not_searched_again_for_a_month(
    client: TestClient,
    db_session: Session,
    application: Application,
    searched: list[str],
    website: str,
) -> None:
    application.company.website = website
    db_session.commit()
    url = f"/applications/{application.id}/contact"
    for _ in range(2):
        body = client.post(f"{url}/search").json()
        assert (body["address"], body["can_search"]) == (None, False)
    assert searched == [website]

    application.company.contact_searched_at = datetime.now(UTC) - timedelta(days=31)
    db_session.commit()
    assert client.get(url).json()["can_search"] is True


@pytest.mark.parametrize("site", ["jobs.lever.co", "gmail.com", "nonsense", None])
def test_nothing_to_search_without_the_company_s_own_website(
    client: TestClient,
    db_session: Session,
    application: Application,
    searched: list[str],
    site: str | None,
) -> None:
    application.company.website = site
    db_session.commit()
    body = client.post(f"/applications/{application.id}/contact/search").json()
    assert (body["address"], body["can_search"]) == (None, False)
    assert searched == []


def test_the_typed_address_is_kept_for_the_whole_company(
    client: TestClient,
    db_session: Session,
    application: Application,
    searched: list[str],
) -> None:
    second = Application(
        user_id=application.user_id,
        company=application.company,
        position="API Engineer",
        applied_at=date(2026, 12, 2),
    )
    db_session.add(second)
    db_session.commit()
    client.post(f"/applications/{application.id}/contact/search")
    response = client.patch(
        f"/applications/{application.id}/contact", json={"address": "Ana@Nimbus.example"}
    )
    assert response.status_code == 200
    body = client.get(f"/applications/{second.id}/contact").json()
    assert (body["address"], body["source"]) == ("ana@nimbus.example", "SAVED")


def test_an_address_in_the_posting_needs_no_search(
    client: TestClient, db_session: Session, application: Application
) -> None:
    application.posting_text = (
        "Ask ana@gmail.com or press@nimbus.example. Apply: jobs@nimbus.example"
    )
    db_session.commit()
    body = client.get(f"/applications/{application.id}/contact").json()
    assert (body["address"], body["source"]) == ("jobs@nimbus.example", "POSTING")


def test_someone_who_wrote_comes_before_everything(
    client: TestClient, db_session: Session, application: Application, searched: list[str]
) -> None:
    client.patch(f"/applications/{application.id}/contact", json={"address": "jobs@nimbus.example"})
    application.company.domain = "nimbus.example"
    db_session.add(
        Email(
            user_id=application.user_id,
            application_id=application.id,
            message_id="<1@test>",
            sender="Ana <ana@nimbus.example>",
            subject="Your application",
            received_at=datetime(2026, 12, 3, tzinfo=UTC),
        )
    )
    db_session.commit()
    body = client.get(f"/applications/{application.id}/contact").json()
    assert (body["address"], body["source"]) == ("ana@nimbus.example", "EMAIL")


def test_another_website_forgets_what_the_old_one_said(
    client: TestClient, application: Application, searched: list[str]
) -> None:
    url = f"/applications/{application.id}/contact"
    client.post(f"{url}/search")
    company = f"/companies/{application.company_id}"
    client.patch(company, json={"location": "Berlin"})
    assert client.get(url).json()["address"] == "careers@nimbus.example"
    client.patch(company, json={"website": "https://nimbus.test"})
    assert client.get(url).json()["address"] is None
    assert client.get(url).json()["can_search"] is True


def test_the_same_website_written_another_way_keeps_the_address(
    client: TestClient, application: Application, searched: list[str]
) -> None:
    url = f"/applications/{application.id}/contact"
    company = f"/companies/{application.company_id}"
    client.patch(company, json={"website": "https://nimbus.example/jobs"})
    client.post(f"{url}/search")
    client.patch(company, json={"website": "nimbus.example"})
    client.patch(company, json={"domain": "mail.nimbus.example"})  # the website still comes first
    body = client.get(url).json()
    assert (body["address"], body["can_search"]) == ("careers@nimbus.example", False)


def test_a_result_for_the_old_website_is_dropped(
    client: TestClient,
    db_session: Session,
    application: Application,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def find(website: str) -> SiteAddress | None:
        # The user corrects the website while the old one is being searched.
        client.patch(f"/companies/{application.company_id}", json={"website": "nimbus.test"})
        return SiteAddress("careers@nimbus.example", "https://nimbus.example/careers")

    monkeypatch.setattr(contact, "find_address", find)
    body = client.post(f"/applications/{application.id}/contact/search").json()
    assert (body["address"], body["can_search"]) == (None, True)
    db_session.refresh(application.company)
    assert application.company.contact_searched_at is None


def test_the_answer_is_for_the_company_the_application_has_now(
    client: TestClient,
    db_session: Session,
    application: Application,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    other = Company(
        user_id=application.user_id, name="Fernhill", contact_email="ana@fernhill.example"
    )
    db_session.add(other)
    db_session.commit()

    def find(website: str) -> SiteAddress | None:
        # Another request moves the application while the old company's website is searched.
        db_session.execute(
            text("UPDATE applications SET company_id = :to WHERE id = :id"),
            {"to": other.id, "id": application.id},
        )
        return SiteAddress("careers@nimbus.example", "https://nimbus.example/careers")

    monkeypatch.setattr(contact, "find_address", find)
    monkeypatch.setattr(db_session, "expire_on_commit", False)  # as in production
    body = client.post(f"/applications/{application.id}/contact/search").json()
    assert body["address"] == "ana@fernhill.example"


def test_an_address_typed_during_a_website_change_is_kept(
    client: TestClient,
    db_session: Session,
    application: Application,
    searched: list[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client.post(f"/applications/{application.id}/contact/search")
    real = get_owned

    def get_then_someone_types(*args: Any) -> Any:
        row = real(*args)
        # Another request saves an address after this one has read the company.
        db_session.execute(
            text("UPDATE companies SET contact_email = 'ana@nimbus.example', contact_page = NULL")
        )
        return row

    monkeypatch.setattr("app.api.companies.get_owned", get_then_someone_types)
    client.patch(f"/companies/{application.company_id}", json={"website": "https://nimbus.test"})
    body = client.get(f"/applications/{application.id}/contact").json()
    assert (body["address"], body["source"]) == ("ana@nimbus.example", "SAVED")


def test_only_a_real_address_and_only_your_own(
    client: TestClient, db_session: Session, application: Application, searched: list[str]
) -> None:
    url = f"/applications/{application.id}/contact"
    for wrong in ("ana@nimbus.example\nBcc: x@y.example", "nobody"):
        assert client.patch(url, json={"address": wrong}).status_code == 422

    other = User(email="other@example.com")
    db_session.add(other)
    db_session.flush()
    application.user_id = other.id
    db_session.commit()
    assert client.patch(url, json={"address": "a@nimbus.example"}).status_code == 404
    assert client.post(f"{url}/search").status_code == 404
    assert searched == []


def test_searches_are_limited(
    client: TestClient,
    application: Application,
    searched: list[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("app.api.applications.CONTACT_SEARCHES_PER_HOUR", 0)
    response = client.post(f"/applications/{application.id}/contact/search")
    assert response.status_code == 429
    assert searched == []

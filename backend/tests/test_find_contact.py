"""Who to write to when no email says: the posting, the user, and what a website once said."""

from datetime import UTC, date, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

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
def found_before(db_session: Session, application: Application) -> None:
    """An address from the company's website, kept from when JobBear searched them."""
    application.company.contact_email = "careers@nimbus.example"
    application.company.contact_page = "https://nimbus.example/careers"
    db_session.commit()


def test_no_address_is_not_an_error(client: TestClient, application: Application) -> None:
    body = client.get(f"/applications/{application.id}/contact").json()
    assert body == {"address": None, "source": None, "page": None, "none_exists": False}


def test_an_address_that_can_not_receive_email_is_refused(
    client: TestClient, application: Application, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(contact, "can_receive", lambda _address: False)
    url = f"/applications/{application.id}/contact"
    response = client.patch(url, json={"address": "ana@nimbus.exmaple"})
    assert response.status_code == 422
    assert response.json()["detail"].startswith("nimbus.exmaple doesn’t take email.")
    assert client.get(url).json()["address"] is None


@pytest.mark.usefixtures("found_before")
def test_the_typed_address_is_kept_for_the_whole_company(
    client: TestClient,
    db_session: Session,
    application: Application,
) -> None:
    second = Application(
        user_id=application.user_id,
        company=application.company,
        position="API Engineer",
        applied_at=date(2026, 12, 2),
    )
    db_session.add(second)
    db_session.commit()
    response = client.patch(
        f"/applications/{application.id}/contact", json={"address": "Ana@Nimbus.example"}
    )
    assert response.status_code == 200
    body = client.get(f"/applications/{second.id}/contact").json()
    assert (body["address"], body["source"]) == ("ana@nimbus.example", "SAVED")


def test_an_address_in_the_posting(
    client: TestClient, db_session: Session, application: Application
) -> None:
    application.posting_text = (
        "Ask ana@gmail.com or press@nimbus.example. Apply: jobs@nimbus.example"
    )
    db_session.commit()
    body = client.get(f"/applications/{application.id}/contact").json()
    assert (body["address"], body["source"]) == ("jobs@nimbus.example", "POSTING")


def test_someone_who_wrote_comes_before_everything(
    client: TestClient, db_session: Session, application: Application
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


@pytest.mark.usefixtures("found_before")
def test_another_website_forgets_what_the_old_one_said(
    client: TestClient, application: Application
) -> None:
    url = f"/applications/{application.id}/contact"
    company = f"/companies/{application.company_id}"
    client.patch(company, json={"location": "Berlin"})
    assert client.get(url).json()["address"] == "careers@nimbus.example"
    client.patch(company, json={"website": "https://nimbus.test"})
    assert client.get(url).json()["address"] is None


@pytest.mark.usefixtures("found_before")
def test_the_same_website_written_another_way_keeps_the_address(
    client: TestClient, application: Application
) -> None:
    url = f"/applications/{application.id}/contact"
    company = f"/companies/{application.company_id}"
    client.patch(company, json={"website": "https://nimbus.example/jobs"})
    client.patch(company, json={"website": "nimbus.example"})
    client.patch(company, json={"domain": "mail.nimbus.example"})  # the website still comes first
    body = client.get(url).json()
    assert body["address"] == "careers@nimbus.example"


@pytest.mark.usefixtures("found_before")
def test_an_address_typed_during_a_website_change_is_kept(
    client: TestClient,
    db_session: Session,
    application: Application,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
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
    client: TestClient, db_session: Session, application: Application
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


def test_each_email_says_which_one_it_is_in_the_user_s_mailbox(
    client: TestClient, db_session: Session, application: Application
) -> None:
    db_session.add(
        Email(
            user_id=application.user_id,
            application_id=application.id,
            message_id="<offer-1@nimbus.example>",
            sender="ana@nimbus.example",
            subject="Your offer",
            received_at=datetime(2026, 12, 3, tzinfo=UTC),
        )
    )
    db_session.commit()
    (email,) = client.get(f"/applications/{application.id}/emails").json()
    assert email["message_id"] == "<offer-1@nimbus.example>"

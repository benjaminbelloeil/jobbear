"""An application's links: the posting, the user's own, and the ones from its emails."""

from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import Application, Company, User
from app.services import application_links

POSTING = "https://www.linkedin.com/jobs/view/42/"


@pytest.fixture
def application(db_session: Session, user: User) -> Application:
    row = Application(
        user_id=user.id,
        company=Company(user_id=user.id, name="Acme"),
        position="Backend Engineer",
        job_url=POSTING,
        applied_at=date(2026, 12, 24),
    )
    db_session.add(row)
    db_session.commit()
    return row


def test_the_posting_is_listed_and_so_is_where_its_text_was_found(
    client: TestClient, db_session: Session, application: Application
) -> None:
    path = f"/applications/{application.id}/links"
    assert [(link["kind"], link["url"]) for link in client.get(path).json()] == [
        ("POSTING", POSTING)
    ]
    application.posting_source_url = "https://jobs.lever.co/acme/1"
    db_session.commit()
    assert [link["url"] for link in client.get(path).json()] == [
        POSTING,
        "https://jobs.lever.co/acme/1",
    ]


def test_add_rename_and_remove_a_link(client: TestClient, application: Application) -> None:
    path = f"/applications/{application.id}/links"
    added = client.post(path, json={"url": " https://github.com/me/test ", "label": "Take-home"})
    assert added.status_code == 201
    assert added.json()["url"] == "https://github.com/me/test"
    assert [link["kind"] for link in client.get(path).json()] == ["POSTING", "ADDED"]

    again = client.post(path, json={"url": "https://github.com/me/test", "label": " "})
    assert again.json()["id"] == added.json()["id"]
    assert again.json()["text"] is None

    link = f"{path}/{added.json()['id']}"
    assert client.delete(link).status_code == 204
    assert client.delete(link).status_code == 404
    assert len(client.get(path).json()) == 1


@pytest.mark.parametrize("url", ["javascript:alert(1)", "github.com/me", "", "   "])
def test_only_web_links(client: TestClient, application: Application, url: str) -> None:
    response = client.post(f"/applications/{application.id}/links", json={"url": url})
    assert response.status_code == 422


def test_there_is_a_limit(
    client: TestClient, application: Application, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(application_links, "MAX_ADDED", 1)
    path = f"/applications/{application.id}/links"
    assert client.post(path, json={"url": "https://a.example/"}).status_code == 201
    assert client.post(path, json={"url": "https://b.example/"}).status_code == 409


def test_nobody_else_can_add_or_remove(
    client: TestClient, db_session: Session, application: Application
) -> None:
    added = client.post(
        f"/applications/{application.id}/links", json={"url": "https://a.example/"}
    ).json()
    other = User(email="other@example.com")
    db_session.add(other)
    db_session.flush()
    application.user_id = other.id
    db_session.commit()
    path = f"/applications/{application.id}/links"
    assert client.post(path, json={"url": "https://b.example/"}).status_code == 404
    assert client.delete(f"{path}/{added['id']}").status_code == 404


def test_a_link_is_removed_only_through_its_own_application(
    client: TestClient, db_session: Session, user: User, application: Application
) -> None:
    second = Application(
        user_id=user.id,
        company_id=application.company_id,
        position="Data Engineer",
        applied_at=date(2026, 12, 24),
    )
    db_session.add(second)
    db_session.commit()
    added = client.post(
        f"/applications/{application.id}/links", json={"url": "https://a.example/"}
    ).json()
    assert client.delete(f"/applications/{second.id}/links/{added['id']}").status_code == 404

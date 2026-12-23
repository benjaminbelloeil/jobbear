"""Your account: name, export and deletion (services/account.py)."""

from base64 import b64decode
from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import Base
from app.models import Application, Company, Email, PassPurchase, Resume, StatusEvent, User
from app.models.enums import ApplicationStatus, EventSource
from app.models.preferences import Preferences
from app.models.user import LoginToken
from app.services.account import export_data

NOW = datetime(2026, 12, 22, 12, 0, tzinfo=UTC)


def fill(db: Session, user: User) -> None:
    """One row in every table that holds a user's data."""
    company = Company(name="Nimbus", user_id=user.id)
    application = Application(
        user_id=user.id, company=company, position="Engineer", applied_at=date(2026, 12, 1)
    )
    resume = Resume(
        user_id=user.id, name="Backend", file_name="cv.pdf", size_bytes=6, data=b"%PDF-\xff"
    )
    db.add_all([company, application, resume])
    db.flush()
    email = Email(
        user_id=user.id,
        application_id=application.id,
        message_id=f"<{user.id}@nimbus.example>",
        sender="jobs@nimbus.example",
        subject="Interview",
        body_text="Secret body",
        received_at=NOW,
    )
    db.add(email)
    db.flush()
    db.add_all(
        [
            StatusEvent(
                application_id=application.id,
                email_id=email.id,
                to_status=ApplicationStatus.APPLIED,
                source=EventSource.MANUAL,
            ),
            Preferences(user_id=user.id, weekly_goal=12),
            PassPurchase(
                user_id=user.id,
                provider="polar",
                provider_order_id=f"order-{user.id}",
                kind="pass_30",
                days=30,
                amount=1200,
                currency="usd",
                starts_at=NOW,
                ends_at=NOW,
            ),
            LoginToken(
                email=user.email, token_hash=str(user.id) * 8, created_at=NOW, expires_at=NOW
            ),
        ]
    )
    db.commit()


def count(db: Session, model: type[Base]) -> int:
    return db.scalar(select(func.count()).select_from(model)) or 0


# --- Name ---------------------------------------------------------------------------------


def test_name_starts_empty_and_can_be_set_tidied_and_cleared(client: TestClient) -> None:
    assert client.get("/account").json()["name"] is None
    assert client.patch("/account", json={"name": "  Alex   Kim "}).json()["name"] == "Alex Kim"
    assert client.get("/account").json()["name"] == "Alex Kim"
    assert client.patch("/account", json={"name": "   "}).json()["name"] is None
    assert client.patch("/account", json={"name": "x" * 101}).status_code == 422


# --- Export -------------------------------------------------------------------------------


def test_export_holds_your_rows_and_nobody_elses(
    client: TestClient, db_session: Session, user: User, other_user: User
) -> None:
    fill(db_session, user)
    fill(db_session, other_user)

    response = client.get("/account/export")

    assert response.status_code == 200
    assert "attachment" in response.headers["content-disposition"]
    assert response.headers["cache-control"] == "no-store"
    data = response.json()
    assert data["account"]["email"] == user.email
    for table in (
        "companies",
        "applications",
        "status_events",
        "emails",
        "resumes",
        "pass_purchases",
    ):
        assert len(data[table]) == 1, table
    assert data["emails"][0]["body_text"] == "Secret body"
    assert b64decode(data["resumes"][0]["data"]) == b"%PDF-\xff"
    assert data["preferences"]["weekly_goal"] == 12
    assert other_user.email not in response.text


def test_export_covers_every_table_with_a_user_id(db_session: Session, user: User) -> None:
    """A new table holding user data must be added to export_data, or this fails."""
    holding = {table.name for table in Base.metadata.tables.values() if "user_id" in table.columns}
    assert holding <= set(export_data(db_session, user, NOW))


# --- Deletion -----------------------------------------------------------------------------


def test_every_user_id_cascades_on_delete() -> None:
    """Deleting the user must delete the rest: no table may keep a user's rows behind."""
    for table in Base.metadata.tables.values():
        if "user_id" in table.columns:
            (key,) = table.columns["user_id"].foreign_keys
            assert (key.column.table.name, key.ondelete) == ("users", "CASCADE"), table.name


def test_delete_removes_everything_of_yours_and_only_yours(
    client: TestClient, db_session: Session, user: User, other_user: User
) -> None:
    fill(db_session, user)
    fill(db_session, other_user)

    typed = user.email.upper()  # case doesn't matter, like at sign-in
    assert client.post("/account/delete", json={"confirm_email": typed}).status_code == 204

    db_session.expire_all()
    left = db_session.scalars(select(User.id)).all()
    assert left == [other_user.id]
    for model in (Company, Application, Email, StatusEvent, Preferences, PassPurchase, LoginToken):
        assert count(db_session, model) == 1, model.__name__


def test_delete_needs_the_right_email(
    client: TestClient, db_session: Session, user: User, other_user: User
) -> None:
    fill(db_session, user)
    for typed in ("", "nope@example.com", other_user.email):
        response = client.post("/account/delete", json={"confirm_email": typed})
        assert response.status_code == 400
    assert count(db_session, User) == 2
    assert count(db_session, Email) == 1


def test_a_deleted_accounts_token_stops_working(
    anon_client: TestClient, auth_headers: dict[str, str], user: User
) -> None:
    body = {"confirm_email": user.email}
    deleted = anon_client.post("/account/delete", json=body, headers=auth_headers)
    assert deleted.status_code == 204
    assert anon_client.get("/account", headers=auth_headers).status_code == 401


def test_an_expired_account_can_still_export_and_delete(
    client: TestClient, db_session: Session, user: User, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Nobody's data is held hostage by an unpaid pass."""
    monkeypatch.setattr(settings, "billing_enabled", True)
    monkeypatch.setattr(settings, "admin_email", "owner@example.org")
    user.trial_ends_at = datetime(2020, 1, 1, tzinfo=UTC)
    db_session.commit()
    assert client.post("/companies", json={"name": "Blocked"}).status_code == 402  # really expired

    assert client.get("/account/export").status_code == 200
    body = {"confirm_email": user.email}
    assert client.post("/account/delete", json=body).status_code == 204

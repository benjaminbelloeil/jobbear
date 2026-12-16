"""Test fixtures.

Tests run against a separate Postgres database (TEST_DATABASE_URL). Tables are created
once per session from the models, and every test runs inside a transaction that is rolled
back afterwards, so tests never see each other's data (even if the code under test commits).

Auth: `client` is logged in by default (it overrides `get_current_user`), so endpoint tests
don't each need a token. Use `anon_client` to test the real JWT check; it can be combined
with `auth_headers`, a real token signed with the test settings from `tests/auth_utils.py`.
`client` is `anon_client` plus that override, so a test gets one behaviour or the other.
"""

from collections.abc import Iterator
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session

from app import models  # noqa: F401  (registers every table on Base.metadata)
from app.api.deps import get_current_user
from app.config import settings
from app.db import Base, get_db
from app.main import app
from app.models import Application, ApplicationStatus, Company, NextAction
from app.services.auth import create_access_token
from tests.auth_utils import TEST_ADMIN_EMAIL, TEST_JWT_ALGORITHM, TEST_JWT_SECRET


@pytest.fixture(scope="session")
def engine() -> Iterator[Engine]:
    engine = create_engine(settings.test_database_url, pool_pre_ping=True)
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield engine
    Base.metadata.drop_all(engine)
    engine.dispose()


@pytest.fixture
def db_session(engine: Engine) -> Iterator[Session]:
    connection = engine.connect()
    transaction = connection.begin()
    # Commits inside the code under test become SAVEPOINT releases, not real commits.
    session = Session(bind=connection, join_transaction_mode="create_savepoint")
    try:
        yield session
    finally:
        session.close()
        transaction.rollback()
        connection.close()


@pytest.fixture
def auth_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    """Point the admin email and JWT settings at the known test values."""
    monkeypatch.setattr(settings, "admin_email", TEST_ADMIN_EMAIL)
    monkeypatch.setattr(settings, "jwt_secret", TEST_JWT_SECRET)
    monkeypatch.setattr(settings, "jwt_algorithm", TEST_JWT_ALGORITHM)
    monkeypatch.setattr(settings, "jwt_expire_minutes", 30)


@pytest.fixture
def auth_headers(auth_settings: None) -> dict[str, str]:
    """`Authorization` header with a real token, built the same way login builds one."""
    return {"Authorization": f"Bearer {create_access_token(TEST_ADMIN_EMAIL)}"}


@pytest.fixture
def anon_client(db_session: Session) -> Iterator[TestClient]:
    """A client with no auth override: requests need a real token, like in production."""

    def override_get_db() -> Iterator[Session]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


@pytest.fixture
def client(anon_client: TestClient) -> TestClient:
    """A client that is already logged in, for tests about what an endpoint does.

    Skips the JWT check by overriding `get_current_user`. tests/test_auth.py checks the
    real thing (with `anon_client`), including that every protected route rejects
    requests without a token.
    """
    app.dependency_overrides[get_current_user] = lambda: TEST_ADMIN_EMAIL
    return anon_client


@pytest.fixture
def company(db_session: Session) -> Company:
    """A saved company, for tests that work on the models directly (no API)."""
    company = Company(name="Acme", domain="acme.com")
    db_session.add(company)
    db_session.flush()  # sends the INSERT so company.id is set; the rollback still undoes it
    return company


@pytest.fixture
def application(db_session: Session, company: Company) -> Application:
    """A saved APPLIED application with no status events yet.

    Built straight from the model, so it skips the create endpoint and its first event.
    Tests that count events start from zero.
    """
    application = Application(
        company=company,
        position="Backend Engineer",
        status=ApplicationStatus.APPLIED,
        next_action=NextAction.WAITING,
        applied_at=date(2026, 10, 1),
    )
    db_session.add(application)
    db_session.flush()
    return application


@pytest.fixture(autouse=True)
def gmail_off(monkeypatch: pytest.MonkeyPatch) -> None:
    """Never reach the real Gmail from a test, whatever GMAIL_ENABLED says in your .env.

    Tests that need the Gmail path turn it back on and replace the Google calls with fakes.
    """
    monkeypatch.setattr(settings, "gmail_enabled", False)

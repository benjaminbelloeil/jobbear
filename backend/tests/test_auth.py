"""POST /auth/login and the JWT helpers it uses."""

from datetime import UTC, datetime, timedelta

import jwt
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.services.auth import create_access_token, decode_access_token, password_hash

ADMIN_EMAIL = "admin@example.com"
ADMIN_PASSWORD = "correct horse battery staple"
TEST_SECRET = "test-secret-that-is-long-enough-for-hs256-0123456789"

# Hashing with argon2 is deliberately slow, so do it once for the whole module.
ADMIN_HASH = password_hash.hash(ADMIN_PASSWORD)


@pytest.fixture(autouse=True)
def admin_account(monkeypatch: pytest.MonkeyPatch) -> None:
    """Point the settings at a known admin account and signing secret for every test."""
    monkeypatch.setattr(settings, "admin_email", ADMIN_EMAIL)
    monkeypatch.setattr(settings, "admin_password_hash", ADMIN_HASH)
    monkeypatch.setattr(settings, "jwt_secret", TEST_SECRET)
    monkeypatch.setattr(settings, "jwt_expire_minutes", 30)


def _login(client: TestClient, email: str, password: str) -> tuple[int, dict[str, object]]:
    response = client.post("/auth/login", json={"email": email, "password": password})
    return response.status_code, response.json()


def test_login_with_right_credentials_returns_bearer_token(client: TestClient) -> None:
    before = datetime.now(UTC)

    status_code, body = _login(client, ADMIN_EMAIL, ADMIN_PASSWORD)

    assert status_code == 200
    assert body["token_type"] == "bearer"
    token = body["access_token"]
    assert isinstance(token, str)
    claims = jwt.decode(token, TEST_SECRET, algorithms=["HS256"])
    assert claims["sub"] == ADMIN_EMAIL
    expires_at = datetime.fromtimestamp(claims["exp"], UTC)
    expected = before + timedelta(minutes=30)
    # `exp` is stored in whole seconds, so allow a small window either side.
    assert expected - timedelta(seconds=2) <= expires_at <= expected + timedelta(seconds=10)


def test_login_email_is_case_insensitive(client: TestClient) -> None:
    status_code, _ = _login(client, "Admin@Example.com", ADMIN_PASSWORD)

    assert status_code == 200


def test_login_with_wrong_password_returns_401(client: TestClient) -> None:
    response = client.post("/auth/login", json={"email": ADMIN_EMAIL, "password": "nope"})

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


def test_login_with_unknown_email_returns_401(client: TestClient) -> None:
    status_code, _ = _login(client, "someone@example.com", ADMIN_PASSWORD)

    assert status_code == 401


def test_wrong_email_and_wrong_password_give_identical_responses(client: TestClient) -> None:
    wrong_password = _login(client, ADMIN_EMAIL, "nope")
    wrong_email = _login(client, "someone@example.com", ADMIN_PASSWORD)

    assert wrong_password == wrong_email


@pytest.mark.parametrize("stored_hash", ["", "change-me"])
def test_login_fails_when_hash_is_unset_or_invalid(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, stored_hash: str
) -> None:
    monkeypatch.setattr(settings, "admin_password_hash", stored_hash)

    # Even an empty password must not match an empty hash.
    assert _login(client, ADMIN_EMAIL, "")[0] == 401
    assert _login(client, ADMIN_EMAIL, ADMIN_PASSWORD)[0] == 401


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"email": ADMIN_EMAIL},
        {"password": ADMIN_PASSWORD},
        {"email": "not-an-email", "password": ADMIN_PASSWORD},
    ],
)
def test_login_with_missing_or_invalid_fields_returns_422(
    client: TestClient, body: dict[str, str]
) -> None:
    response = client.post("/auth/login", json=body)

    assert response.status_code == 422


def test_decode_access_token_round_trips_the_subject() -> None:
    assert decode_access_token(create_access_token(ADMIN_EMAIL)) == ADMIN_EMAIL


def test_decode_access_token_rejects_expired_token() -> None:
    long_ago = datetime.now(UTC) - timedelta(days=1)
    token = create_access_token(ADMIN_EMAIL, now=long_ago)

    with pytest.raises(jwt.ExpiredSignatureError):
        decode_access_token(token)


def test_decode_access_token_rejects_wrong_signature() -> None:
    forged = jwt.encode(
        {"sub": ADMIN_EMAIL, "exp": datetime.now(UTC) + timedelta(minutes=5)},
        "some-other-secret-that-is-also-long-enough-0123",
        algorithm="HS256",
    )

    with pytest.raises(jwt.InvalidSignatureError):
        decode_access_token(forged)


def test_decode_access_token_rejects_unsigned_token() -> None:
    unsigned = jwt.encode({"sub": ADMIN_EMAIL, "exp": 9999999999}, key="", algorithm="none")

    with pytest.raises(jwt.InvalidTokenError):
        decode_access_token(unsigned)

"""Auth: POST /auth/login, the JWT helpers, and the token check on every other route."""

import json
import re
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import jwt
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.services.auth import create_access_token, decode_access_token, password_hash
from tests.auth_utils import TEST_ADMIN_EMAIL, TEST_JWT_SECRET, make_token

ADMIN_EMAIL = TEST_ADMIN_EMAIL
ADMIN_PASSWORD = "correct horse battery staple"
TEST_SECRET = TEST_JWT_SECRET

# Hashing with argon2 is deliberately slow, so do it once for the whole module.
ADMIN_HASH = password_hash.hash(ADMIN_PASSWORD)

# The only routes reachable without a JWT. Adding one here is a security decision: say why
# in main.py, next to where the router is mounted.
PUBLIC_ROUTES = {
    ("POST", "/auth/login"),  # how you get a token in the first place
    ("GET", "/health"),  # the host's health check calls it without a token
    ("POST", "/emails/inbound"),  # the email receiver; checked by X-Inbound-Secret instead
}


@pytest.fixture(autouse=True)
def admin_account(auth_settings: None, monkeypatch: pytest.MonkeyPatch) -> None:
    """Known admin email, password and signing secret for every test (never the real .env)."""
    monkeypatch.setattr(settings, "admin_password_hash", ADMIN_HASH)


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


# --- The token check on protected routes (6.2) ---


HTTP_METHODS = {"get", "post", "put", "patch", "delete"}


def _api_routes() -> list[tuple[str, str]]:
    """Every (method, path) the app serves, read from the app rather than a hand-kept list.

    Uses the OpenAPI schema, FastAPI's public view of every route. (`app.routes` doesn't
    work: since FastAPI 0.166 an included router shows up there as one lazy entry, not as
    its routes.) A route with `include_in_schema=False` would be missed; the API has none.
    """
    paths: dict[str, dict[str, Any]] = app.openapi()["paths"]
    return sorted(
        (method.upper(), path)
        for path, operations in paths.items()
        for method in operations
        if method in HTTP_METHODS
    )


def _fill_path(path: str) -> str:
    """Turn `/applications/{application_id}` into `/applications/1`."""
    return re.sub(r"\{[^}]+\}", "1", path)


def test_public_route_list_matches_the_app() -> None:
    # If a public route is renamed or removed, this set must not silently go stale.
    assert set(_api_routes()) >= PUBLIC_ROUTES


@pytest.mark.parametrize(
    ("method", "path"),
    [r for r in _api_routes() if r not in PUBLIC_ROUTES],
    ids=lambda value: str(value),
)
def test_every_other_route_needs_a_token(anon_client: TestClient, method: str, path: str) -> None:
    """A route someone forgot to protect fails here, and so fails CI.

    The routes come from `app.routes` when the tests are collected, so new routes are
    covered without editing this file. The token check runs before body validation and
    before the endpoint itself, so even stub endpoints answer 401 here.
    """
    response = anon_client.request(method, _fill_path(path))

    assert response.status_code == 401, f"{method} {path} is reachable without a token"
    assert response.headers["www-authenticate"] == "Bearer"


def test_there_are_protected_routes_to_walk() -> None:
    # Guards the walk itself: an empty list would make the test above pass vacuously.
    assert len([r for r in _api_routes() if r not in PUBLIC_ROUTES]) >= 10


def test_valid_token_is_accepted(anon_client: TestClient, auth_headers: dict[str, str]) -> None:
    response = anon_client.get("/applications", headers=auth_headers)

    assert response.status_code == 200


def test_token_from_login_is_accepted(anon_client: TestClient) -> None:
    login = anon_client.post("/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    token = login.json()["access_token"]

    response = anon_client.get("/stats/summary", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 200


def test_subject_is_compared_case_insensitively(anon_client: TestClient) -> None:
    token = make_token(sub=ADMIN_EMAIL.upper())

    response = anon_client.get("/applications", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 200


@pytest.mark.parametrize(
    "token",
    [
        pytest.param(make_token(expires_in=timedelta(minutes=-1)), id="expired"),
        pytest.param(
            make_token(secret="some-other-secret-that-is-also-long-enough-0123"),
            id="wrong-secret",
        ),
        pytest.param(
            jwt.encode({"sub": ADMIN_EMAIL, "exp": 9999999999}, key="", algorithm="none"),
            id="alg-none",
        ),
        # Signed with the right secret, but HS512 isn't on the allow-list.
        pytest.param(make_token(algorithm="HS512"), id="wrong-algorithm"),
        pytest.param(make_token(sub=None), id="missing-sub"),
        pytest.param(make_token(expires_in=None), id="missing-exp"),
        pytest.param(make_token(sub="someone@example.com"), id="sub-not-admin"),
        pytest.param("not-a-jwt", id="garbage"),
    ],
)
def test_bad_token_returns_401(anon_client: TestClient, token: str) -> None:
    response = anon_client.get("/applications", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    # Same body for every failure: the response doesn't say which check failed.
    assert response.json() == {"detail": "Could not validate credentials"}


def test_tampered_token_returns_401(anon_client: TestClient, auth_headers: dict[str, str]) -> None:
    header, payload, signature = auth_headers["Authorization"].removeprefix("Bearer ").split(".")
    forged_payload = jwt.utils.base64url_encode(
        json.dumps({"sub": "someone@example.com", "exp": 9999999999}).encode()
    ).decode()
    tampered = f"{header}.{forged_payload}.{signature}"

    response = anon_client.get("/applications", headers={"Authorization": f"Bearer {tampered}"})

    assert response.status_code == 401


def test_non_bearer_authorization_header_returns_401(anon_client: TestClient) -> None:
    response = anon_client.get("/applications", headers={"Authorization": "Basic YWRtaW46eA=="})

    assert response.status_code == 401


# --- Routes that stay public ---


def test_health_works_without_a_token(anon_client: TestClient) -> None:
    assert anon_client.get("/health").status_code == 200


def test_login_works_without_a_token(anon_client: TestClient) -> None:
    response = anon_client.post(
        "/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}
    )

    assert response.status_code == 200


INBOUND_SECRET = "test-inbound-secret"
INBOUND_FIXTURE = Path(__file__).parent / "fixtures" / "inbound_email.json"


@pytest.fixture
def inbound_payload(monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    monkeypatch.setattr(settings, "inbound_email_secret", INBOUND_SECRET)
    data: dict[str, Any] = json.loads(INBOUND_FIXTURE.read_text())
    return data


def test_inbound_email_works_with_secret_and_no_token(
    anon_client: TestClient, inbound_payload: dict[str, Any]
) -> None:
    response = anon_client.post(
        "/emails/inbound", json=inbound_payload, headers={"X-Inbound-Secret": INBOUND_SECRET}
    )

    assert response.status_code == 201


def test_inbound_email_with_wrong_secret_is_401(
    anon_client: TestClient, inbound_payload: dict[str, Any]
) -> None:
    response = anon_client.post(
        "/emails/inbound", json=inbound_payload, headers={"X-Inbound-Secret": "wrong"}
    )

    assert response.status_code == 401


def test_a_user_token_does_not_replace_the_inbound_secret(
    anon_client: TestClient, inbound_payload: dict[str, Any], auth_headers: dict[str, str]
) -> None:
    response = anon_client.post("/emails/inbound", json=inbound_payload, headers=auth_headers)

    assert response.status_code == 401

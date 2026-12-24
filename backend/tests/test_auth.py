"""Auth: the JWT helpers and the token check on every route except the public ones.

Magic-link sign-in itself is tested in tests/test_magic_link.py.
"""

import json
import re
from datetime import timedelta
from pathlib import Path
from typing import Any

import jwt
import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.models import User
from app.services.auth import create_access_token, decode_access_token
from tests.auth_utils import make_token

# The only routes reachable without a JWT. Adding one here is a security decision: say why
# in main.py, next to where the router is mounted.
PUBLIC_ROUTES = {
    ("POST", "/auth/magic-link"),  # asking for a sign-in link: you have no token yet
    ("POST", "/auth/magic-link/verify"),  # trading the link for a token
    ("GET", "/auth/methods"),  # which sign-in buttons to show
    ("POST", "/auth/google/start"),  # where to go to sign in with Google
    ("POST", "/auth/google/finish"),  # trading Google's code for a token
    ("GET", "/health"),  # the host's health check calls it without a token
    ("POST", "/emails/inbound"),  # the email receiver; checked by X-Inbound-Secret instead
    ("POST", "/billing/webhooks/polar"),  # Polar; checked by its webhook signature instead
}


@pytest.fixture(autouse=True)
def known_auth(auth_settings: None) -> None:
    """Known signing secret for every test (never the real .env)."""


# --- JWT helpers ---


def test_decode_access_token_round_trips_the_subject() -> None:
    assert decode_access_token(create_access_token("42")) == "42"


def test_decode_access_token_rejects_expired_token() -> None:
    with pytest.raises(jwt.ExpiredSignatureError):
        decode_access_token(make_token(sub="42", expires_in=timedelta(minutes=-1)))


def test_decode_access_token_rejects_wrong_signature() -> None:
    other = make_token(sub="42", secret="some-other-secret-that-is-also-long-enough-0123")
    with pytest.raises(jwt.InvalidSignatureError):
        decode_access_token(other)


def test_decode_access_token_rejects_unsigned_token() -> None:
    unsigned = jwt.encode({"sub": "42", "exp": 9999999999}, key="", algorithm="none")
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


def test_token_for_a_deleted_account_is_refused(
    anon_client: TestClient, db_session: Any, user: User, auth_headers: dict[str, str]
) -> None:
    db_session.delete(user)
    db_session.flush()

    response = anon_client.get("/applications", headers=auth_headers)

    assert response.status_code == 401


@pytest.mark.parametrize(
    "token",
    [
        pytest.param(make_token(sub="1", expires_in=timedelta(minutes=-1)), id="expired"),
        pytest.param(
            make_token(sub="1", secret="some-other-secret-that-is-also-long-enough-0123"),
            id="wrong-secret",
        ),
        pytest.param(
            jwt.encode({"sub": "1", "exp": 9999999999}, key="", algorithm="none"),
            id="alg-none",
        ),
        # Signed with the right secret, but HS512 isn't on the allow-list.
        pytest.param(make_token(sub="1", algorithm="HS512"), id="wrong-algorithm"),
        pytest.param(make_token(sub=None), id="missing-sub"),
        pytest.param(make_token(sub="1", expires_in=None), id="missing-exp"),
        pytest.param(make_token(sub="999999999"), id="no-such-account"),
        pytest.param(make_token(sub="admin@example.com"), id="sub-not-an-id"),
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
        json.dumps({"sub": "999999999", "exp": 9999999999}).encode()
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


def test_asking_for_a_sign_in_link_works_without_a_token(anon_client: TestClient) -> None:
    response = anon_client.post("/auth/magic-link", json={"email": "anyone@example.com"})

    assert response.status_code == 202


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

"""ENVIRONMENT=production refuses unsafe settings (services/production_checks.py)."""

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, settings
from app.main import create_app
from app.services.production_checks import production_problems

SAFE: dict[str, Any] = {
    "environment": "production",
    "jwt_secret": "x" * 48,
    "admin_email": "owner@example.org",
    "app_url": "https://jobbear.test",
    "email_provider": "resend",
    "resend_api_key": "re_test_key",
    "cors_origins": ["https://jobbear.test"],
    "inbound_email_domain": "",
    "inbound_email_secret": "",
}


def cfg(**changes: Any) -> Settings:
    return Settings(_env_file=None, **{**SAFE, **changes})  # type: ignore[call-arg]


def test_safe_settings_pass() -> None:
    assert production_problems(cfg()) == []


@pytest.mark.parametrize(
    ("changes", "mentions"),
    [
        ({"jwt_secret": "change-me"}, "JWT_SECRET"),
        ({"jwt_secret": "short"}, "JWT_SECRET"),
        ({"admin_email": "you@example.com"}, "ADMIN_EMAIL"),
        ({"app_url": "http://jobbear.test"}, "APP_URL"),
        ({"email_provider": "log"}, "EMAIL_PROVIDER"),
        ({"resend_api_key": ""}, "RESEND_API_KEY"),
        ({"cors_origins": ["https://jobbear.test", "http://localhost:5173"]}, "CORS_ORIGINS"),
        ({"inbound_email_domain": "in.jobbear.test"}, "INBOUND_EMAIL_SECRET"),
    ],
)
def test_each_unsafe_setting_is_named(changes: dict[str, Any], mentions: str) -> None:
    problems = production_problems(cfg(**changes))
    assert len(problems) == 1
    assert mentions in problems[0]


def test_forwarding_with_its_secret_is_fine() -> None:
    settings_ = cfg(inbound_email_domain="in.jobbear.test", inbound_email_secret="s" * 32)
    assert production_problems(settings_) == []


def test_production_server_refuses_to_start_with_defaults(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "environment", "production")
    monkeypatch.setattr(settings, "jwt_secret", "change-me")

    with pytest.raises(RuntimeError, match="JWT_SECRET"), TestClient(create_app()):
        pass


def test_development_starts_with_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "environment", "development")
    monkeypatch.setattr(settings, "jwt_secret", "change-me")

    with TestClient(create_app()) as client:
        assert client.get("/health").status_code in (200, 503)

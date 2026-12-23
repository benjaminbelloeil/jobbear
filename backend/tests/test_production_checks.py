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
    return Settings(_env_file=None, **{**SAFE, **changes})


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


POLAR_READY: dict[str, Any] = {
    "billing_enabled": True,
    "polar_server": "production",
    "polar_access_token": "polar_oat_x",
    "polar_webhook_secret": "whsec_x",
    "polar_product_pass_30": "prod_30",
    "polar_product_pass_90": "prod_90",
}
BACKUPS: dict[str, Any] = {
    "scheduler_enabled": True,
    "backup_s3_endpoint": "https://account.r2.example",
    "backup_s3_bucket": "jobbear-backups",
    "backup_s3_access_key_id": "id",
    "backup_s3_secret_access_key": "secret",
    "backup_age_recipient": "age1publickey",
}
# Everything a server needs before strangers may sign up.
OPEN: dict[str, Any] = {
    **POLAR_READY,
    **BACKUPS,
    "signup_open": True,
    "ai_daily_limit_per_user": 100,
}


RENEWALS = {"polar_product_renew_30": "r30", "polar_product_renew_90": "r90"}


def test_open_sign_up_with_passes_on_sale_is_fine() -> None:
    assert production_problems(cfg(**OPEN)) == []


@pytest.mark.parametrize(
    "changes",
    [{"billing_enabled": False}, {"polar_server": "sandbox"}],
    ids=["billing-off", "sandbox"],
)
def test_open_sign_up_needs_real_billing(changes: dict[str, Any]) -> None:
    problems = production_problems(cfg(**{**OPEN, **changes}))
    assert any("SIGNUP_OPEN" in p for p in problems)


def test_closed_sign_up_may_try_the_sandbox() -> None:
    # Testing payments on the live server before opening sign-up is allowed.
    assert production_problems(cfg(**{**POLAR_READY, "polar_server": "sandbox"})) == []


def test_billing_names_every_missing_polar_setting() -> None:
    problems = production_problems(
        cfg(**{**POLAR_READY, "polar_webhook_secret": "", "polar_product_pass_90": ""})
    )
    assert len(problems) == 1
    assert "POLAR_WEBHOOK_SECRET" in problems[0] and "POLAR_PRODUCT_PASS_90" in problems[0]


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


def test_automatic_renewal_needs_both_products_or_neither() -> None:
    assert production_problems(cfg(**POLAR_READY)) == []
    half = production_problems(cfg(**{**POLAR_READY, "polar_product_renew_30": "r30"}))
    assert any("POLAR_PRODUCT_RENEW_90" in problem for problem in half)
    assert production_problems(cfg(**{**POLAR_READY, **RENEWALS, "scheduler_enabled": True})) == []


def test_automatic_renewal_needs_the_scheduler_that_sends_reminders() -> None:
    [problem] = production_problems(cfg(**{**POLAR_READY, **RENEWALS, "scheduler_enabled": False}))
    assert "SCHEDULER_ENABLED" in problem


def test_strangers_email_never_goes_through_the_free_gemini_plan() -> None:
    open_on_gemini = {**OPEN, "ai_provider": "gemini"}
    [problem] = production_problems(cfg(**open_on_gemini))
    assert "GEMINI_PAID_PLAN" in problem
    assert production_problems(cfg(**open_on_gemini, gemini_paid_plan=True)) == []


def test_the_founding_price_needs_both_discounts() -> None:
    (problem,) = production_problems(cfg(**POLAR_READY, polar_discount_founding_30="d30"))
    assert "POLAR_DISCOUNT_FOUNDING_90" in problem
    both = {"polar_discount_founding_30": "d30", "polar_discount_founding_90": "d90"}
    assert production_problems(cfg(**POLAR_READY, **both)) == []


def test_open_sign_up_needs_a_daily_ai_limit() -> None:
    problems = production_problems(cfg(**{**OPEN, "ai_daily_limit_per_user": 0}))
    assert len(problems) == 1
    assert "AI_DAILY_LIMIT_PER_USER" in problems[0]


def test_open_sign_up_needs_backups() -> None:
    without = {name: "" for name in BACKUPS if name.startswith("backup_")}
    problems = production_problems(cfg(**{**OPEN, **without}))
    assert len(problems) == 1
    assert "BACKUP_S3_BUCKET" in problems[0]


def test_backups_can_be_off_while_sign_up_is_closed() -> None:
    assert production_problems(cfg()) == []


@pytest.mark.parametrize(
    ("changes", "mentions"),
    [
        ({"backup_s3_bucket": ""}, "BACKUP_S3_BUCKET"),  # half set up: silently no backups
        ({"backup_age_recipient": "AGE-SECRET-KEY-1ABC"}, "public key"),
        ({"scheduler_enabled": False}, "SCHEDULER_ENABLED"),
    ],
)
def test_backups_that_would_not_work_are_refused(changes: dict[str, Any], mentions: str) -> None:
    problems = production_problems(cfg(**{**BACKUPS, **changes}))
    assert len(problems) == 1
    assert mentions in problems[0]
    assert "SECRET-KEY-1ABC" not in problems[0]

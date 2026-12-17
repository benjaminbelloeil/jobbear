"""Crash reporting is off by default and never sends personal data (6.10c)."""

from typing import Any

import pytest
import sentry_sdk

from app.config import Settings
from app.integrations.error_tracking import init_error_tracking, scrub_breadcrumb, scrub_event


def test_no_dsn_means_sentry_never_starts(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[dict[str, Any]] = []
    monkeypatch.setattr(sentry_sdk, "init", lambda **kwargs: calls.append(kwargs))

    assert init_error_tracking(Settings(sentry_dsn="")) is False
    assert calls == []


def test_a_dsn_starts_sentry_with_personal_data_off(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[dict[str, Any]] = []
    monkeypatch.setattr(sentry_sdk, "init", lambda **kwargs: calls.append(kwargs))

    started = init_error_tracking(
        Settings(sentry_dsn="https://key@o0.ingest.sentry.io/1", sentry_environment="staging")
    )

    assert started is True
    options = calls[0]
    assert options["environment"] == "staging"
    assert options["traces_sample_rate"] == 0.0
    assert options["max_request_body_size"] == "never"
    assert options["data_collection"] == {
        "user_info": False,
        "cookies": {"mode": "off"},
        "url_query_params": {"mode": "off"},
        "http_bodies": [],
        "database_query_data": False,
        "stack_frame_variables": False,
    }
    # The hooks Sentry calls really scrub.
    sent = options["before_send"]({"user": {"email": "me@example.com"}}, {})
    assert "user" not in sent
    assert options["before_breadcrumb"]({"category": "log", "message": "x"}, {}) is None


def test_the_real_sdk_accepts_these_options() -> None:
    # Guards against an SDK upgrade renaming an option: init would then fail at startup.
    init_error_tracking(Settings(sentry_dsn="https://key@o0.ingest.sentry.io/1"))
    client = sentry_sdk.get_client()
    try:
        assert client.is_active()
        assert client.options["max_request_body_size"] == "never"
    finally:
        client.close()
        sentry_sdk.init()  # back to a disabled client for the other tests


def test_scrub_event_removes_what_identifies_a_person() -> None:
    event: dict[str, Any] = {
        "user": {"email": "me@example.com", "id": "7"},
        "request": {
            "url": "https://api.jobbear.org/auth/magic-link/verify?token=secret",
            "query_string": "token=secret",
            "data": {"body_text": "Hi Benjamin, we'd like to invite you…"},
            "cookies": {"session": "abc"},
            "env": {"REMOTE_ADDR": "1.2.3.4"},
            "headers": {
                "Authorization": "Bearer jwt",
                "Cookie": "session=abc",
                "X-Inbound-Secret": "s3cret",
                "Content-Type": "application/json",
                "User-Agent": "curl/8",
            },
        },
        "exception": {
            "values": [{"stacktrace": {"frames": [{"function": "f", "vars": {"api_key": "sk"}}]}}]
        },
    }

    scrubbed = scrub_event(event, {})

    assert "user" not in scrubbed
    request = scrubbed["request"]
    assert request["url"] == "https://api.jobbear.org/auth/magic-link/verify"
    assert not {"query_string", "data", "cookies", "env"} & set(request)
    assert request["headers"] == {"Content-Type": "application/json", "User-Agent": "curl/8"}
    assert "vars" not in scrubbed["exception"]["values"][0]["stacktrace"]["frames"][0]


def test_scrub_event_handles_an_event_without_a_request() -> None:
    assert scrub_event({"message": "boom"}, {}) == {"message": "boom"}


def test_log_breadcrumbs_are_dropped() -> None:
    crumb = {"category": "log", "message": "Sign-in link for me@example.com: https://…?token=x"}
    assert scrub_breadcrumb(crumb, {}) is None


def test_http_breadcrumbs_lose_their_query_string() -> None:
    crumb = {"category": "httplib", "data": {"url": "https://api.resend.com/emails?x=1"}}
    assert scrub_breadcrumb(crumb, {}) == {
        "category": "httplib",
        "data": {"url": "https://api.resend.com/emails"},
    }

"""Magic-link sign-in: requesting a link, using it, and the rules around both (6.8d).

The email is never really sent: `send` is a fake that records (to, link), or the API runs
with EMAIL_PROVIDER=log.
"""

from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.integrations import mailer
from app.integrations.mailer import EmailNotSentError, send_magic_link, send_no_account_notice
from app.models import LoginToken, NoAccountNotice, User
from app.services.auth import decode_access_token
from app.services.magic_link import InvalidLinkError, hash_token, request_link, verify
from tests.auth_utils import TEST_ADMIN_EMAIL

NOW = datetime(2026, 12, 16, 12, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def known_settings(auth_settings: None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "signup_open", False)
    monkeypatch.setattr(settings, "email_provider", "log")
    monkeypatch.setattr(settings, "app_url", "https://app.example")
    monkeypatch.setattr(settings, "magic_link_minutes", 15)
    monkeypatch.setattr(settings, "magic_link_max_per_hour", 5)


class Outbox:
    def __init__(self) -> None:
        self.sent: list[tuple[str, str]] = []

    def __call__(self, to: str, link: str) -> None:
        self.sent.append((to, link))

    def token(self) -> str:
        _, link = self.sent[-1]
        return parse_qs(urlsplit(link).query)["token"][0]


def ask(
    db: Session, email: str, outbox: Outbox, now: datetime = NOW, notices: Outbox | None = None
) -> None:
    """Request a link. Sign-in links land in `outbox`, "no account" notices in `notices`
    as (to, signup_url)."""
    request_link(db, settings, email, now=now, send=outbox, send_no_account=notices or Outbox())


def tokens(db: Session) -> int:
    return db.scalar(select(func.count()).select_from(LoginToken)) or 0


# --- Requesting a link ---


def test_owner_gets_a_link_to_the_verify_page(db_session: Session) -> None:
    outbox = Outbox()

    ask(db_session, "  Admin@Example.com ", outbox)

    ((to, link),) = outbox.sent
    assert to == TEST_ADMIN_EMAIL  # normalised: trimmed, lowercase
    assert link.startswith("https://app.example/auth/verify?token=")


def test_only_a_hash_of_the_token_is_stored(db_session: Session) -> None:
    outbox = Outbox()
    ask(db_session, TEST_ADMIN_EMAIL, outbox)

    stored = db_session.scalars(select(LoginToken)).one()

    assert stored.token_hash == hash_token(outbox.token())
    assert outbox.token() not in stored.token_hash
    assert stored.expires_at == NOW + timedelta(minutes=15)


def test_closed_signup_sends_a_stranger_the_no_account_notice(db_session: Session) -> None:
    outbox, notices = Outbox(), Outbox()
    ask(db_session, " Stranger@Example.com", outbox, notices=notices)

    assert outbox.sent == []  # no sign-in link
    assert notices.sent == [("stranger@example.com", "https://app.example/#pricing")]
    assert tokens(db_session) == 0  # no login token, not even an unusable one
    assert db_session.scalar(select(func.count()).select_from(NoAccountNotice)) == 1
    # Still nobody's account: the notice never creates one.
    assert db_session.scalar(select(User).where(User.email == "stranger@example.com")) is None


def test_the_notice_points_to_signup_url_when_set(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "signup_url", "https://app.example/start-trial")
    notices = Outbox()
    ask(db_session, "stranger@example.com", Outbox(), notices=notices)
    assert notices.sent == [("stranger@example.com", "https://app.example/start-trial")]


def test_a_stranger_gets_the_notice_only_so_often(db_session: Session) -> None:
    notices = Outbox()
    for minute in range(7):
        ask(
            db_session,
            "stranger@example.com",
            Outbox(),
            now=NOW + timedelta(minutes=minute),
            notices=notices,
        )
    assert len(notices.sent) == 5  # magic_link_max_per_hour, like sign-in links

    ask(db_session, "stranger@example.com", Outbox(), now=NOW + timedelta(hours=2), notices=notices)
    assert len(notices.sent) == 6

    # The limit is per address: someone else still gets theirs.
    ask(db_session, "someone-else@example.com", Outbox(), notices=notices)
    assert len(notices.sent) == 7


def test_owner_and_existing_accounts_never_get_the_notice(
    db_session: Session, other_user: User
) -> None:
    outbox, notices = Outbox(), Outbox()
    ask(db_session, TEST_ADMIN_EMAIL, outbox, notices=notices)
    ask(db_session, other_user.email, outbox, notices=notices)
    assert len(outbox.sent) == 2
    assert notices.sent == []


def test_open_signup_sends_a_link_not_the_notice(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "signup_open", True)
    outbox, notices = Outbox(), Outbox()
    ask(db_session, "new@example.com", outbox, notices=notices)
    assert len(outbox.sent) == 1
    assert notices.sent == []


def test_a_failed_notice_is_not_an_error(db_session: Session) -> None:
    def broken(_to: str, _url: str) -> None:
        raise EmailNotSentError("provider down")

    request_link(
        db_session, settings, "stranger@example.com", now=NOW, send=Outbox(), send_no_account=broken
    )  # no raise


def test_the_notice_log_lines_never_name_the_address(
    db_session: Session, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("INFO")
    for _ in range(6):  # five sent, then one refused by the limit
        ask(db_session, "stranger@example.com", Outbox())
    assert "No-account notice sent" in caplog.text
    assert "No-account notice refused" in caplog.text
    assert "stranger@example.com" not in caplog.text


def test_existing_accounts_sign_in_even_when_signup_is_closed(
    db_session: Session, other_user: User
) -> None:
    outbox = Outbox()
    ask(db_session, other_user.email, outbox)
    assert len(outbox.sent) == 1


def test_open_signup_lets_anyone_ask(db_session: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "signup_open", True)
    outbox = Outbox()
    ask(db_session, "new@example.com", outbox)
    assert len(outbox.sent) == 1


def test_one_address_can_ask_only_so_often(db_session: Session) -> None:
    outbox = Outbox()
    for minute in range(7):
        ask(db_session, TEST_ADMIN_EMAIL, outbox, now=NOW + timedelta(minutes=minute))
    assert len(outbox.sent) == 5

    ask(db_session, TEST_ADMIN_EMAIL, outbox, now=NOW + timedelta(hours=2))  # an hour later
    assert len(outbox.sent) == 6


def test_a_failed_send_is_not_an_error(db_session: Session) -> None:
    def broken(_to: str, _link: str) -> None:
        raise EmailNotSentError("provider down")

    request_link(
        db_session, settings, TEST_ADMIN_EMAIL, now=NOW, send=broken, send_no_account=Outbox()
    )  # no raise


def test_the_api_answers_the_same_whoever_asks(
    anon_client: TestClient, db_session: Session, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level("INFO")
    owner = anon_client.post("/auth/magic-link", json={"email": TEST_ADMIN_EMAIL})
    stranger = anon_client.post("/auth/magic-link", json={"email": "stranger@example.com"})

    assert owner.status_code == stranger.status_code == 202
    assert owner.json() == stranger.json() == {"sent": True, "delivery": "log"}
    assert owner.headers["content-type"] == stranger.headers["content-type"]
    # Different emails went out behind the identical answers.
    assert "Sign-in link for" in caplog.text
    assert "No-account notice sent" in caplog.text
    assert db_session.scalar(select(func.count()).select_from(NoAccountNotice)) == 1


def test_the_api_rejects_a_non_email(anon_client: TestClient) -> None:
    assert anon_client.post("/auth/magic-link", json={"email": "nope"}).status_code == 422


# --- Using the link ---


def test_first_sign_in_creates_the_account(db_session: Session) -> None:
    outbox = Outbox()
    ask(db_session, TEST_ADMIN_EMAIL, outbox)

    signed_in = verify(db_session, outbox.token(), now=NOW + timedelta(minutes=1))

    assert signed_in.email == TEST_ADMIN_EMAIL
    assert signed_in.last_login_at == NOW + timedelta(minutes=1)


def test_a_link_works_once(db_session: Session) -> None:
    outbox = Outbox()
    ask(db_session, TEST_ADMIN_EMAIL, outbox)
    verify(db_session, outbox.token(), now=NOW)

    with pytest.raises(InvalidLinkError):
        verify(db_session, outbox.token(), now=NOW)


def test_an_expired_link_is_refused(db_session: Session) -> None:
    outbox = Outbox()
    ask(db_session, TEST_ADMIN_EMAIL, outbox)

    with pytest.raises(InvalidLinkError):
        verify(db_session, outbox.token(), now=NOW + timedelta(minutes=16))


def test_an_unknown_link_is_refused(db_session: Session) -> None:
    with pytest.raises(InvalidLinkError):
        verify(db_session, "x" * 43, now=NOW)


def test_verify_endpoint_gives_a_token_for_the_account(
    anon_client: TestClient, db_session: Session
) -> None:
    outbox = Outbox()
    ask(db_session, TEST_ADMIN_EMAIL, outbox, now=datetime.now(UTC))

    response = anon_client.post("/auth/magic-link/verify", json={"token": outbox.token()})

    assert response.status_code == 200
    account = db_session.scalars(select(User).where(User.email == TEST_ADMIN_EMAIL)).one()
    assert decode_access_token(response.json()["access_token"]) == str(account.id)

    me = anon_client.get(
        "/auth/me", headers={"Authorization": f"Bearer {response.json()['access_token']}"}
    )
    assert me.json() == {"id": account.id, "email": TEST_ADMIN_EMAIL}

    again = anon_client.post("/auth/magic-link/verify", json={"token": outbox.token()})
    assert again.status_code == 400


# --- Sending the email ---


def test_log_provider_writes_the_link_to_the_log(caplog: pytest.LogCaptureFixture) -> None:
    send_magic_link(settings, "a@example.com", "https://app.example/auth/verify?token=abc")
    assert "https://app.example/auth/verify?token=abc" in caplog.text


def test_resend_provider_posts_to_resend(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "email_provider", "resend")
    monkeypatch.setattr(settings, "resend_api_key", "re_test")
    calls: list[dict[str, object]] = []

    def fake_post(url: str, **kwargs: object) -> httpx.Response:
        calls.append({"url": url, **kwargs})
        return httpx.Response(200, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx, "post", fake_post)

    send_magic_link(settings, "a@example.com", "https://app.example/auth/verify?token=abc")

    (call,) = calls
    assert call["url"] == mailer.RESEND_URL
    assert call["headers"] == {"Authorization": "Bearer re_test"}
    sent = call["json"]
    assert isinstance(sent, dict)
    assert sent["to"] == ["a@example.com"]
    assert sent["subject"] == "Your JobBear sign-in link"
    # Both parts go out, each with the link.
    assert "https://app.example/auth/verify?token=abc" in sent["text"]
    assert "https://app.example/auth/verify?token=abc" in sent["html"]


def test_resend_without_a_key_is_a_clear_error(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "email_provider", "resend")
    monkeypatch.setattr(settings, "resend_api_key", "")
    with pytest.raises(EmailNotSentError, match="RESEND_API_KEY"):
        send_magic_link(settings, "a@example.com", "https://x")


def test_resend_refusing_is_email_not_sent(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "email_provider", "resend")
    monkeypatch.setattr(settings, "resend_api_key", "re_test")

    def refuse(url: str, **_kwargs: object) -> httpx.Response:
        return httpx.Response(422, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx, "post", refuse)
    with pytest.raises(EmailNotSentError):
        send_magic_link(settings, "a@example.com", "https://x")


def test_log_provider_notice_leaves_the_address_out(caplog: pytest.LogCaptureFixture) -> None:
    send_no_account_notice(settings, "a@example.com", "https://app.example/#pricing")
    assert "https://app.example/#pricing" in caplog.text
    assert "a@example.com" not in caplog.text


def test_resend_provider_sends_the_notice(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "email_provider", "resend")
    monkeypatch.setattr(settings, "resend_api_key", "re_test")
    calls: list[dict[str, object]] = []

    def fake_post(url: str, **kwargs: object) -> httpx.Response:
        calls.append({"url": url, **kwargs})
        return httpx.Response(200, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx, "post", fake_post)

    send_no_account_notice(settings, "a@example.com", "https://app.example/#pricing")

    (call,) = calls
    sent = call["json"]
    assert isinstance(sent, dict)
    assert sent["to"] == ["a@example.com"]
    assert sent["subject"] == "There's no JobBear account for this email"
    assert "https://app.example/#pricing" in sent["text"]
    assert "auth/verify" not in sent["text"] + sent["html"]


# --- Protecting the day's sending quota ---


def test_strangers_cannot_use_up_the_days_emails(
    db_session: Session, monkeypatch: pytest.MonkeyPatch, other_user: User
) -> None:
    """New addresses stop at the daily cap; people with an account still get their link."""
    monkeypatch.setattr(settings, "signup_open", True)
    monkeypatch.setattr(settings, "new_address_emails_per_day", 2)
    outbox = Outbox()

    for name in ("a", "b", "c"):
        ask(db_session, f"{name}@example.com", outbox)
    ask(db_session, other_user.email, outbox)
    ask(db_session, TEST_ADMIN_EMAIL, outbox)

    assert [to for to, _ in outbox.sent] == [
        "a@example.com",
        "b@example.com",
        other_user.email,
        TEST_ADMIN_EMAIL,
    ]


def test_no_account_notices_count_toward_the_same_daily_cap(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "new_address_emails_per_day", 1)
    notices = Outbox()

    ask(db_session, "a@example.com", Outbox(), notices=notices)
    ask(db_session, "b@example.com", Outbox(), notices=notices)
    ask(db_session, "c@example.com", Outbox(), now=NOW + timedelta(hours=25), notices=notices)

    assert [to for to, _ in notices.sent] == ["a@example.com", "c@example.com"]


def test_one_visitor_cannot_ask_for_links_to_many_addresses(
    anon_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "magic_link_max_per_ip_per_hour", 2)

    def post(name: str, ip: str) -> int:
        return anon_client.post(
            "/auth/magic-link", json={"email": f"{name}@example.com"}, headers={"X-Real-IP": ip}
        ).status_code

    assert [post(name, "203.0.113.7") for name in "abc"] == [202, 202, 429]
    assert post("d", "203.0.113.8") == 202  # someone else isn't affected
    # One home IPv6 connection owns a whole /64, so its addresses count as one visitor.
    assert [post(n, f"2001:db8:1:2::{n}") for n in "abc"] == [202, 202, 429]

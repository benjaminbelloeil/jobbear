"""Reading email addresses, and checking that one can receive email."""

from typing import Any

import pytest
from email_validator import EmailUndeliverableError

from app.integrations import mail_addresses
from app.integrations.mail_addresses import (
    addresses_in,
    automatic_mailbox,
    hiring_address,
    site_host,
)

# The real check. Everywhere else in the tests it is replaced (conftest.any_address_works).
can_receive = mail_addresses.can_receive


@pytest.mark.parametrize(
    "website",
    [
        *("", "acme", "localhost", "127.0.0.1", "127.1", "2130706433", "[::1]", "https://["),
        *("ftp://acme.com", "https://acme.com:8080", "https://user@acme.com", "acme .com", "co.uk"),
    ],
)
def test_not_a_website(website: str) -> None:
    assert site_host(website) is None


def test_reads_what_people_type() -> None:
    assert site_host(" https://www.Acme.com/jobs?x=1 ") == "www.acme.com"
    assert site_host("http://acme.com") == "acme.com"
    assert site_host("bücher.example") == "xn--bcher-kva.example"


def test_addresses_in_a_text() -> None:
    assert addresses_in("Write to Jobs@Acme.com, or (jobs@acme.com). a@b") == ["jobs@acme.com"]
    text = "Write to jobs@acme.com. Or (hr@acme.com), talent@acme.com..."
    assert addresses_in(text) == ["jobs@acme.com", "hr@acme.com", "talent@acme.com"]


@pytest.mark.parametrize(
    "text",
    [
        "careers [at] acme.com",  # hidden from programs on purpose
        f"jobs@{'a' * 320}.acme.com jobs@-x.acme.com jobs@{'a.' * 150}acme.com",
        "jobs..x@acme.com",
        "jobs@acme.com..evil.com jobs@acme.com@evil.com jobs@acme.com_evil.com",
    ],
)
def test_never_half_an_address(text: str) -> None:
    assert addresses_in(text) == []


def test_only_mailboxes_for_people_who_apply() -> None:
    for mailbox in ("careers", "jobs", "hr", "hr.mx", "talento", "work", "recruiting-eu"):
        assert hiring_address(f"{mailbox}@acme.com"), mailbox
    for mailbox in ("press", "sales", "ana.lopez", "info", "workshop", "personalized", "chris"):
        assert not hiring_address(f"{mailbox}@acme.com"), mailbox


def test_mailboxes_nobody_reads() -> None:
    assert automatic_mailbox("careers-noreply@acme.com")
    assert automatic_mailbox("jobs.do-not-reply@acme.com")
    assert not automatic_mailbox("careers@acme.com")


def test_an_address_works_unless_its_domain_surely_takes_no_email(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    asked: list[str] = []

    def look_up(address: str, **_how: Any) -> None:
        asked.append(address)
        if address.endswith("@gmial.con"):
            raise EmailUndeliverableError("no such domain")

    monkeypatch.setattr(mail_addresses, "validate_email", look_up)
    assert can_receive("ana@acme.com")
    assert not can_receive("ana@gmial.con")
    assert asked == ["ana@acme.com", "ana@gmial.con"]

"""Email addresses: which ones a text has, what kind of mailbox each is, and whether it can work."""

import re
from urllib.parse import urlsplit

from email_validator import EmailUndeliverableError, validate_email

from app.integrations.matching import own_domain

# How long the user may wait for the check below.
DNS_SECONDS = 3

# Mailboxes for people who apply. Any other (sales, press) is left alone: a wrong mailbox is worse
# than asking the user.
_HIRING = (
    *("career", "job", "recruit", "talent", "hiring", "people", "hr", "humanresources", "work"),
    *("empleo", "talento", "seleccion", "rrhh", "reclutamiento", "vacante"),
    *("bewerbung", "karriere", "personal"),
)
_WHOLE_WORDS = frozenset({"hr", "work", "people", "personal"})
_ADDRESS = re.compile(
    r"(?<![A-Za-z0-9._%+@-])[A-Za-z0-9._%+-]{1,64}"
    # "++" never gives a character back, so what follows is checked after the whole domain:
    # "jobs@acme.com..evil.com" is no address, "jobs@acme.com." is one at the end of a sentence.
    r"@[A-Za-z0-9-]++(?:\.[A-Za-z0-9-]++)++(?!\.+[A-Za-z0-9-]|[@_])"
)
# The longest address mail servers accept.
_MAX_ADDRESS = 254
_LABEL = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")
# Found anywhere in the part before the @, punctuation dropped: "careers.no-reply".
_AUTOMATIC = ("noreply", "donotreply", "notification", "mailerdaemon", "postmaster")


def site_host(website: str) -> str | None:
    """The host in what the user typed: "acme.com", "https://www.acme.com/jobs". Or None."""
    text = website.strip()
    try:
        parts = urlsplit(text if "://" in text else f"https://{text}")
        host, port = parts.hostname or "", parts.port
    except ValueError:  # "https://["
        return None
    if parts.scheme not in {"http", "https"} or port not in {None, 80, 443} or parts.username:
        return None
    try:
        host = host.rstrip(".").encode("idna").decode().lower()
    except UnicodeError:
        return None
    # A last part of digits is an IP address, however it is written (127.1).
    if own_domain(host) is None or not re.fullmatch(r"(?:[a-z0-9-]+\.)+(?!\d+$)[a-z0-9-]+", host):
        return None
    return host


def hiring_address(address: str) -> bool:
    """True for a mailbox for people who apply: careers@, jobs@, talento@."""
    mailbox = address.split("@")[0].lower()
    words = re.split(r"[^a-z]+", mailbox)
    return any(
        name in words or (name not in _WHOLE_WORDS and mailbox.startswith(name)) for name in _HIRING
    )


def automatic_mailbox(address: str) -> bool:
    """True for a mailbox nobody reads: careers-noreply@, do.not.reply@."""
    mailbox = "".join(ch for ch in address.split("@")[0].lower() if ch.isalnum())
    return any(word in mailbox for word in _AUTOMATIC)


def _can_exist(address: str) -> bool:
    mailbox, _, domain = address.partition("@")
    return (
        len(address) <= _MAX_ADDRESS
        and all(mailbox.split("."))  # no dot at the start, at the end or twice in a row
        and all(_LABEL.fullmatch(label) for label in domain.split("."))
    )


def addresses_in(text: str) -> list[str]:
    """Every email address written in a text, lowercase, in order, once each."""
    found = (match.group().lower() for match in _ADDRESS.finditer(text))
    return [address for address in dict.fromkeys(found) if _can_exist(address)]


def can_receive(address: str) -> bool:
    """False when the domain surely takes no email, such as "gmial.con" or a company's old domain.

    Asks DNS where its email goes. No server tells whether one mailbox there exists without being
    sent an email, so a wrong name at a real domain still gets through. No answer counts as True:
    a slow DNS server must not stop a good email.
    """
    try:
        validate_email(address, check_deliverability=True, timeout=DNS_SECONDS)
    except EmailUndeliverableError:
        return False
    return True

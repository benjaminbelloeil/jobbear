"""Find an address to write to on a company's own website.

The home page and the few pages it links that usually have one (contact, careers, about). Only an
address that is written there counts, and only at the site's own domain: none is ever guessed. One
that a site hides from programs stays hidden.

The user names the website, so this server would open whatever they type. That is the attack known
as SSRF: "https://10.0.0.5/" or a name that points there would reach machines only we can reach.
So, for the first page and again for every redirect:
    - https on the usual port, no address written as numbers;
    - every address the name stands for must be a public one;
    - the connection goes to the address that was checked. Looking the name up a second time
      could give another answer (DNS rebinding).
What a page says is never shown to the user, except the address found in it.
"""

import ipaddress
import logging
import re
import socket
import string
import threading
import time
import zlib
from collections.abc import Callable
from dataclasses import dataclass
from urllib.parse import SplitResult, unquote, urljoin, urlsplit

import httpx

from app.integrations.email_parsing import links_and_text
from app.integrations.matching import own_domain

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 5
# For the whole search: the user is waiting for it.
MAX_SECONDS = 15
MAX_PAGES = 5
MAX_REDIRECTS = 3
MAX_BYTES = 2 * 1024 * 1024
USER_AGENT = "JobBear (+https://jobbear.org)"

# Mailboxes for people who apply, then ones for anybody. Any other (sales, press, a person's own)
# is left alone: a wrong mailbox is worse than asking the user.
_HIRING = (
    *("career", "job", "recruit", "talent", "hiring", "people", "hr", "humanresources", "work"),
    *("empleo", "talento", "seleccion", "rrhh", "reclutamiento", "vacante"),
    *("bewerbung", "karriere", "personal"),
)
_GENERAL = (
    *("contact", "info", "hello", "hi", "hey", "office", "team", "mail"),
    *("contacto", "hola", "kontakt", "hallo"),
)
_WHOLE_WORDS = frozenset({"hr", "hi", "hey", "work", "team", "mail", "people", "personal"})
_PAGES = (
    *("career", "job", "contact", "about", "team", "work-with", "join-us", "imprint"),
    *("empleo", "trabaja", "contacto", "nosotros"),
    *("karriere", "kontakt", "impressum", "ueber-uns"),
)
_ADDRESS = re.compile(
    r"(?<![A-Za-z0-9._%+@-])[A-Za-z0-9._%+-]{1,64}"
    # "++" never gives a character back, so what follows is checked after the whole domain:
    # "jobs@acme.com..evil.com" is no address, "jobs@acme.com." is one at the end of a sentence.
    r"@[A-Za-z0-9-]++(?:\.[A-Za-z0-9-]++)++(?!\.+[A-Za-z0-9-]|[@_])"
)
# What an address is made of, also when half of it is written as "&#46;".
_UNFINISHED = string.ascii_letters + string.digits + "._%+-@&#"
# The longest address mail servers accept.
_MAX_ADDRESS = 254
_LABEL = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")
# Found anywhere in the part before the @, punctuation dropped: "careers.no-reply".
_AUTOMATIC = ("noreply", "donotreply", "notification", "mailerdaemon", "postmaster")

# IPv4 addresses inside IPv6 ones: for networks that only have IPv6, and an old way to write them.
_IPV4_INSIDE = (ipaddress.ip_network("64:ff9b::/96"), ipaddress.ip_network("::/96"))

type Lookup = Callable[[str], list[str]]


class SiteRefusedError(Exception):
    """Not a page on a public website, or it didn't answer with one."""


@dataclass(frozen=True)
class SiteAddress:
    address: str
    page: str


@dataclass(frozen=True)
class _Page:
    url: str
    links: list[str]
    text: str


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


def _lookup(host: str) -> list[str]:
    return [str(row[4][0]) for row in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)]


def _time_left(deadline: float) -> float:
    left = deadline - time.monotonic()
    if left <= 0:
        raise SiteRefusedError("too slow")
    return left


def _in_time[T](work: Callable[[], T], deadline: float) -> T:
    """The work's answer, or SiteRefusedError when the deadline passes first.

    A name lookup has no time limit, and httpx has one per wait, not for a whole request: a site
    that sends a byte now and then would never reach it. So the work runs in a thread, which is
    left behind if it takes too long and stops at its next step.
    """
    answer: list[T] = []
    errors: list[Exception] = []

    def run() -> None:
        try:
            answer.append(work())
        except Exception as e:  # raised again below, in the thread that asked
            errors.append(e)

    thread = threading.Thread(target=run, daemon=True)
    thread.start()
    thread.join(_time_left(deadline))
    if errors:
        raise errors[0]
    if not answer:
        raise SiteRefusedError("too slow")
    return answer[0]


def _public_address(host: str, lookup: Lookup) -> str:
    """One IP address of the host, after checking that all of them are public."""
    try:
        found = [ipaddress.ip_address(ip.partition("%")[0]) for ip in lookup(host)]
    except (OSError, ValueError, UnicodeError) as e:
        raise SiteRefusedError("no such website") from e
    # is_global is False for private, loopback, link-local and reserved ones. The old ways to
    # write an IPv4 address inside an IPv6 one are refused too.
    if not found or not all(
        ip.is_global
        and not ip.is_multicast
        and not (ip.version == 6 and (ip.ipv4_mapped or ip.sixtofour or ip.teredo))
        and not any(ip in network for network in _IPV4_INSIDE)
        for ip in found
    ):
        raise SiteRefusedError("not a public website")
    # IPv4 first: not every server has IPv6.
    return str(min(found, key=lambda ip: ip.version))


def _read(response: httpx.Response, deadline: float) -> tuple[bytes, bool]:
    """The page, unpacked, up to MAX_BYTES, and whether that is all of it.

    Unpacked here and not by httpx, which unpacks each piece whole: a few kilobytes can hold
    gigabytes.
    """
    packing = response.headers.get("content-encoding", "identity").strip().lower()
    if packing not in {"identity", "gzip"}:
        raise SiteRefusedError("packed in a way we didn't ask for")
    unpacker = zlib.decompressobj(wbits=31) if packing == "gzip" else None
    body = b""
    for piece in response.iter_raw():
        room = MAX_BYTES - len(body)
        body += unpacker.decompress(piece, room) if unpacker else piece[:room]
        if len(body) >= MAX_BYTES or time.monotonic() > deadline:
            break
    else:
        return body, unpacker is None or unpacker.eof
    return body, False


def _page(url: str, html: str, whole: bool) -> _Page:
    """What the page says. The start of a long one is still worth reading, but not an address it
    may end in the middle of: "jobs@acme.com" of "jobs@acme.com.evil.com", with a tag anywhere."""
    if not whole and html.rfind("<") > html.rfind(">"):
        html = html[: html.rfind("<")]  # half a tag
    links, text = links_and_text(html)
    if not whole:
        text = text.rstrip(_UNFINISHED)
    return _Page(url, links, text)


def _open_now(url: str, site: str, client: httpx.Client, lookup: Lookup, deadline: float) -> _Page:
    for _ in range(MAX_REDIRECTS + 1):
        host = site_host(url)
        # A redirect to another company's site is not this company's.
        if host is None or own_domain(host) != site:
            raise SiteRefusedError("left the website")
        address = _public_address(host, lookup)
        parts = urlsplit(url)
        netloc = f"[{address}]" if ":" in address else address
        target = SplitResult("https", netloc, parts.path or "/", parts.query, "").geturl()
        page = SplitResult("https", host, parts.path or "/", parts.query, "").geturl()
        try:
            with client.stream(
                "GET",
                target,
                headers={
                    "Host": host,
                    "User-Agent": USER_AGENT,
                    "Accept": "text/html",
                    "Accept-Encoding": "gzip",
                },
                timeout=min(TIMEOUT_SECONDS, _time_left(deadline)),
                # The certificate must be for the name, although we connect to a number.
                extensions={"sni_hostname": host},
                follow_redirects=False,
            ) as response:
                if response.has_redirect_location:
                    url = urljoin(page, response.headers["location"])
                    continue
                kind = response.headers.get("content-type", "")
                if response.status_code != 200 or not kind.startswith("text/html"):
                    raise SiteRefusedError("no page there")
                body, whole = _read(response, deadline)
                html = body.decode(response.encoding or "utf-8", errors="replace")
                return _page(page, html, whole)
        # ValueError: a redirect to "https://[". LookupError: an encoding that doesn't exist.
        except (httpx.HTTPError, httpx.InvalidURL, LookupError, ValueError, zlib.error) as e:
            raise SiteRefusedError("the website didn't answer") from e
    raise SiteRefusedError("too many redirects")


def _open(url: str, site: str, client: httpx.Client, lookup: Lookup, deadline: float) -> _Page:
    return _in_time(lambda: _open_now(url, site, client, lookup, deadline), deadline)


def _rank(address: str) -> int | None:
    """0 for a hiring mailbox, 1 for a general one, None for one to leave alone."""
    mailbox = address.split("@")[0].lower()
    words = re.split(r"[^a-z]+", mailbox)
    for rank, names in enumerate((_HIRING, _GENERAL)):
        for name in names:
            if name in words or (name not in _WHOLE_WORDS and mailbox.startswith(name)):
                return rank
    return None


def hiring_address(address: str) -> bool:
    """True for a mailbox for people who apply: careers@, jobs@, talento@."""
    return _rank(address) == 0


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


def best_address(addresses: list[str], domain: str) -> str | None:
    """The best mailbox at `domain` for someone who applied, or None."""
    ranked = [
        (rank, address)
        for address in addresses
        if own_domain(address.split("@")[1]) == domain
        and not automatic_mailbox(address)
        and (rank := _rank(address)) is not None
    ]
    return min(ranked, key=lambda found: found[0])[1] if ranked else None


def _likely_pages(home: _Page, site: str) -> list[str]:
    """The pages the home page links that may have an address, the most promising first."""
    found: dict[str, int] = {}
    for link in home.links:
        try:
            url = urljoin(home.url, link).partition("#")[0]
            path = unquote(urlsplit(url).path).lower()
        except ValueError:
            continue
        host = site_host(url)
        if host is None or own_domain(host) != site or url == home.url:
            continue
        rank = next((i for i, word in enumerate(_PAGES) if word in path), None)
        if rank is not None:
            found.setdefault(url, rank)
    return sorted(found, key=lambda url: found[url])[: MAX_PAGES - 1]


def find_address(
    website: str, client: httpx.Client | None = None, lookup: Lookup = _lookup
) -> SiteAddress | None:
    """The best address on the website and the page that has it. None if it has none.

    Raises SiteRefusedError if the website can't be opened at all.
    """
    host = site_host(website)
    site = own_domain(host) if host else None
    if host is None or site is None:
        raise SiteRefusedError("not a website")
    deadline = time.monotonic() + MAX_SECONDS
    # trust_env=False: a proxy set on the server would look the name up again by itself.
    own = client or httpx.Client(timeout=TIMEOUT_SECONDS, trust_env=False)
    try:
        home = _open(f"https://{host}/", site, own, lookup, deadline)
        waiting = _likely_pages(home, site)
        general: SiteAddress | None = None
        page: _Page | None = home
        while page is not None:
            mailto = [
                unquote(link[7:].partition("?")[0])
                for link in page.links
                if link.lower().startswith("mailto:")
            ]
            best = best_address(addresses_in(" ".join([*mailto, page.text])), site)
            if best is not None:
                if _rank(best) == 0:
                    return SiteAddress(best, page.url)
                general = general or SiteAddress(best, page.url)
            page = None
            while waiting and page is None and time.monotonic() < deadline:
                try:
                    page = _open(waiting.pop(0), site, own, lookup, deadline)
                except SiteRefusedError:
                    continue
        return general
    finally:
        if client is None:
            own.close()

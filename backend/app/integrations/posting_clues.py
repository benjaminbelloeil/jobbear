"""What an application's emails say about where the job is posted.

Most hiring tools confirm an application without a link to the job or its place. But they send
the email from their own domain (no-reply@ashbyhq.com), and often link the company's board
(jobs.ashbyhq.com/globex), whose name can't always be guessed from the company's.

The links are only read, never opened, and a board's name is checked before it is used: it ends
up in the address of a site's API (see job_postings).
"""

import re
from collections.abc import Iterable
from dataclasses import dataclass
from urllib.parse import SplitResult, parse_qsl, unquote, urlsplit

from app.integrations.job_postings import is_board_name
from app.integrations.matching import candidate_domains, sender_domain

_SENDERS = {
    "greenhouse.io": "Greenhouse",
    "greenhouse-mail.io": "Greenhouse",
    "lever.co": "Lever",
    "ashbyhq.com": "Ashby",
    "workable.com": "Workable",
    "workablemail.com": "Workable",
    "smartrecruiters.com": "SmartRecruiters",
}
# Sites whose addresses start with the company: jobs.lever.co/<company>/...
_BOARD_HOSTS = {
    "boards.greenhouse.io": "Greenhouse",
    "job-boards.greenhouse.io": "Greenhouse",
    "job-boards.eu.greenhouse.io": "Greenhouse",
    "jobs.lever.co": "Lever",
    "jobs.eu.lever.co": "Lever",
    "jobs.ashbyhq.com": "Ashby",
    "you.ashbyhq.com": "Ashby",
    "apply.workable.com": "Workable",
    "jobs.smartrecruiters.com": "SmartRecruiters",
}
# First parts of those addresses that are not a company. Lever's emails really say "undefined".
_NOT_A_BOARD = frozenset({"undefined", "embed", "my-applications", "api", "j"})
# <company>.workable.com, except Workable's own.
_WORKABLE = re.compile(r"(?!(?:www|jobs|apply|help|resources|get)\.)([a-z0-9-]+)\.workable\.com")
_MAX_NAMES = 2


@dataclass(frozen=True)
class Clues:
    # (site, board) of the company, from a link that names it.
    boards: tuple[tuple[str, str], ...] = ()
    # The hiring tools that sent the emails.
    sites: frozenset[str] = frozenset()
    # Other names the board may have: some companies use their domain ("nimbus.com").
    names: tuple[str, ...] = ()


NO_CLUES = Clues()


def _split(link: str) -> SplitResult | None:
    try:
        parts = urlsplit(link)
        return parts if parts.hostname else None
    except ValueError:  # "https://["
        return None


def _addresses(links: Iterable[str]) -> list[SplitResult]:
    """The links, and the address inside those that count clicks: ...?dest=https%3A%2F%2F..."""
    found = []
    for link in links:
        if (parts := _split(link)) is None:
            continue
        found.append(parts)
        inside = (value for _, value in parse_qsl(parts.query) if value.startswith("https://"))
        found += [address for value in inside if (address := _split(value))]
    return found


def _board(parts: SplitResult) -> tuple[str, str] | None:
    host = parts.hostname or ""
    if own := _WORKABLE.fullmatch(host):
        return "Workable", own[1]
    path = [unquote(piece) for piece in parts.path.split("/") if piece]
    if host == "jobs.smartrecruiters.com" and path[:1] == ["my-applications"]:
        path = path[1:]
    site = _BOARD_HOSTS.get(host)
    if site is None or not path or path[0] in _NOT_A_BOARD or not is_board_name(path[0]):
        return None
    return site, path[0]


def _domain_names(company: str, hosts: Iterable[str]) -> list[str]:
    """ "nimbus.com" for Nimbus; "initechlabs" and "initechlabs.com" for Initech."""
    key = "".join(ch for ch in company.casefold() if ch.isalnum())
    names = []
    for host in hosts:
        domain = candidate_domains(host)[-1:]  # the shortest: name.tld
        if len(key) < 4 or not domain or not domain[0].startswith(key):
            continue
        label = domain[0].split(".")[0]
        names += [domain[0]] if label == key else [label, domain[0]]
    return list(dict.fromkeys(names))[:_MAX_NAMES]


def read_clues(company: str, senders: Iterable[str], links: Iterable[str]) -> Clues:
    domains = [domain for sender in senders if (domain := sender_domain(sender))]
    addresses = _addresses(links)
    boards = [board for parts in addresses if (board := _board(parts))]
    parents = {parent for domain in domains for parent in candidate_domains(domain)}
    hosts = [*domains, *(parts.hostname or "" for parts in addresses)]
    return Clues(
        boards=tuple(dict.fromkeys(boards)),
        sites=frozenset(_SENDERS[parent] for parent in parents & _SENDERS.keys()),
        names=tuple(_domain_names(company, hosts)),
    )

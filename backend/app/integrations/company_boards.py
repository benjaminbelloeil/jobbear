"""Find a job on its company's own job board, when all we have is a link to LinkedIn or none.

Many companies post the same job on a hiring site that publishes it for apps
(integrations.job_postings). Their boards are named after the company, so "Sur Labs" is looked
for at .../surlabs and .../sur-labs on each site. When the application's emails say which site or
board it is (integrations.posting_clues), only that one is asked.

A wrong job description is worse than none: it would end up in the user's interview notes. So a
job counts only if its title is the same (or adds just its place), its place agrees, and it is the
only one like that. Any doubt returns None and the user pastes the text.
"""

import logging
import re
import unicodedata
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

import httpx

from app.integrations.job_postings import (
    Posting,
    PostingLink,
    PostingNotFoundError,
    PostingUnavailableError,
    fetch_posting,
    get_json,
)
from app.integrations.posting_clues import NO_CLUES, Clues

logger = logging.getLogger(__name__)

# Shorter than for a link the user gave us: most of these boards don't exist.
TIMEOUT_SECONDS = 5
_LEGAL_ENDINGS = frozenset(
    {"inc", "llc", "ltd", "gmbh", "ag", "corp", "corporation", "sa", "sapi", "cv", "de"}
)
# LinkedIn writes these when the company doesn't want to be named.
_HIDDEN_NAMES = frozenset({"stealth", "confidential", "confidencial", "anonymous"})
_WORK_MODES = frozenset({"remote", "hybrid", "onsite", "on", "site", "remoto", "hibrido"})
# Words in places that say nothing alone: New York and New Delhi, Mexico City and Kansas City.
_PLACE_FILLER = _WORK_MODES | {
    *("city", "area", "metropolitan", "greater", "region", "state", "province"),
    *("new", "san", "santa", "st", "saint", "united", "north", "south", "east", "west"),
    *("the", "of", "de", "la", "los", "las", "el", "and", "or", "in", "anywhere"),
}

# "Remote - US" and "United States (Remote)" are one place.
_SHORT_PLACES = {"us": "states", "usa": "states", "uk": "kingdom"}


@dataclass(frozen=True)
class _Job:
    title: str
    places: str
    remote: bool
    url: str


def _words(text: str) -> list[str]:
    """Lowercase words without accents or punctuation."""
    plain = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.findall(r"[a-z0-9]+", plain.casefold())


def board_names(company: str) -> list[str]:
    """What the company's board may be called: "Sur Labs, Inc." -> surlabs, sur-labs."""
    words = _words(company.replace(".", ""))  # "S.A. de C.V." -> sa de cv
    while len(words) > 1 and words[-1] in _LEGAL_ENDINGS:
        words.pop()
    if not words or words[0] in _HIDDEN_NAMES or len("".join(words)) < 3:
        return []
    return list(dict.fromkeys(["".join(words), "-".join(words)]))


def _short_names(company: str) -> list[str]:
    """ "OpenArt AI" is "openart" on its board. Only for a site its emails came from: anywhere
    else it could be another company."""
    words = company.split()
    return board_names(" ".join(words[:-1])) if words[1:] and words[-1].lower() == "ai" else []


def _title_with_place(job: _Job, wanted: str) -> bool:
    """The title with only the job's own place added: "Engineer - México Only", in Mexico."""
    title, start = (_words(text) for text in (job.title, wanted))
    added = {_SHORT_PLACES.get(word, word) for word in title[len(start) :]}
    places = _place_words(job.places)
    return bool(start and added & (places - _PLACE_FILLER)) and (
        title[: len(start)] == start and added <= places | _WORK_MODES | {"only", "solo"}
    )


def _same_title(a: str, b: str) -> bool:
    first, second = ([w for w in _words(title) if w not in _WORK_MODES] for title in (a, b))
    return bool(first) and first == second


def _place_words(place: str) -> set[str]:
    return {_SHORT_PLACES.get(word, word) for word in _words(place)}


def _same_place(wanted: str, job: _Job) -> bool:
    wanted_words, places = _place_words(wanted), _place_words(job.places)
    named = places - _PLACE_FILLER
    if not named:  # "Remote", without saying from where
        return bool(wanted_words & {"remote", "remoto"}) and (job.remote or "remote" in places)
    return bool(wanted_words & named)


def _greenhouse(board: str, data: Any) -> list[_Job]:
    return [
        _Job(
            job["title"],
            (job.get("location") or {}).get("name") or "",
            False,
            f"https://job-boards.greenhouse.io/{board}/jobs/{job['id']}",
        )
        for job in data["jobs"]
    ]


def _lever(host: str) -> Callable[[str, Any], list[_Job]]:
    def read(board: str, data: Any) -> list[_Job]:
        jobs = []
        for job in data:
            where = job.get("categories") or {}
            places = where.get("allLocations") or [where.get("location") or ""]
            jobs.append(
                _Job(
                    job["text"],
                    " / ".join(places),
                    job.get("workplaceType") == "remote",
                    f"https://{host}/{board}/{job['id']}",
                )
            )
        return jobs

    return read


def _ashby(board: str, data: Any) -> list[_Job]:
    jobs = []
    for job in data["jobs"]:
        places = [job.get("location") or ""]
        places += [other.get("location") or "" for other in job.get("secondaryLocations") or []]
        jobs.append(
            _Job(
                job["title"],
                " / ".join(places),
                bool(job.get("isRemote")),
                f"https://jobs.ashbyhq.com/{board}/{job['id']}",
            )
        )
    return jobs


def _workable(board: str, data: Any) -> list[_Job]:
    # A job open in six countries comes as six rows with one link.
    return [
        _Job(
            job["title"],
            " ".join(job.get(part) or "" for part in ("city", "state", "country")),
            bool(job.get("telecommuting")),
            f"https://apply.workable.com/{board}/j/{job['shortcode']}/",
        )
        for job in data["jobs"]
    ]


def _smartrecruiters(board: str, data: Any) -> list[_Job]:
    return [
        _Job(
            job["name"],
            (job.get("location") or {}).get("fullLocation") or "",
            bool((job.get("location") or {}).get("remote")),
            f"https://jobs.smartrecruiters.com/{board}/{job['id']}",
        )
        for job in data["content"]
    ]


# {board}, and {title} for the site that sends 100 jobs at most and has to be searched.
_BOARDS: tuple[tuple[str, str, Callable[[str, Any], list[_Job]]], ...] = (
    ("Greenhouse", "https://boards-api.greenhouse.io/v1/boards/{board}/jobs", _greenhouse),
    ("Lever", "https://api.lever.co/v0/postings/{board}?mode=json", _lever("jobs.lever.co")),
    ("Lever", "https://api.eu.lever.co/v0/postings/{board}?mode=json", _lever("jobs.eu.lever.co")),
    ("Ashby", "https://api.ashbyhq.com/posting-api/job-board/{board}", _ashby),
    ("Workable", "https://apply.workable.com/api/v1/widget/accounts/{board}", _workable),
    (
        "SmartRecruiters",
        "https://api.smartrecruiters.com/v1/companies/{board}/postings?limit=100&q={title}",
        _smartrecruiters,
    ),
)


def _places(
    company: str, clues: Clues
) -> list[tuple[str, str, Callable[[str, Any], list[_Job]], str]]:
    """Where to look: (site, API address, reader, board). Narrower the more the emails say.

    Fewer requests, too: Workable stops answering a server that asks for many unknown companies.
    """
    if clues.boards:
        return [(*at, board) for site, board in clues.boards for at in _BOARDS if at[0] == site]
    names = board_names(company)
    if not names or not clues.sites:
        return [(*at, name) for at in _BOARDS for name in names]
    names = list(dict.fromkeys([*names, *_short_names(company), *clues.names]))
    return [(*at, name) for at in _BOARDS if at[0] in clues.sites for name in names]


def find_posting(
    company: str,
    position: str,
    location: str | None,
    client: httpx.Client | None = None,
    *,
    any_place: bool = False,
    clues: Clues = NO_CLUES,
) -> tuple[Posting, str] | None:
    """The job on the company's own board, and its link. None unless it is surely this one.

    `any_place` accepts the only job with that title wherever it is, for when nobody said where:
    3 of 4 jobs are the only one with their title on their company's board.
    """
    places = _places(company, clues)
    if not places or not (location or any_place):
        return None
    own = client or httpx.Client(timeout=TIMEOUT_SECONDS)

    def jobs_at(place: tuple[str, str, Callable[[str, Any], list[_Job]], str]) -> list[_Job]:
        site, api, read, board = place
        try:
            slug = quote(board, safe="")
            url = api.format(board=slug, title=quote(position, safe=""))
            return read(slug, get_json(PostingLink(site, url, "", board), own))
        except (PostingNotFoundError, PostingUnavailableError):
            return []
        except (KeyError, TypeError, AttributeError) as e:
            logger.warning("%s sent a board in an unknown shape (%s)", site, type(e).__name__)
            return []

    try:
        with ThreadPoolExecutor(len(places)) as pool:
            jobs = [job for found in pool.map(jobs_at, places) for job in found]
        here = [job for job in jobs if any_place or _same_place(location or "", job)]
        links = {job.url for job in here if _same_title(job.title, position)} or {
            job.url for job in here if _title_with_place(job, position)
        }
        if len(links) > 1 and not any_place:
            # "Irvine, CA" shares its state with San Francisco, CA: the whole place decides.
            wanted = _place_words(location or "")
            links = {
                job.url for job in here if job.url in links and wanted <= _place_words(job.places)
            }
        if len(links) != 1:
            return None
        link = links.pop()
        try:
            posting = fetch_posting(link, own)
        except (PostingNotFoundError, PostingUnavailableError):
            return None
        return (posting, link) if posting.text else None
    finally:
        if client is None:
            own.close()

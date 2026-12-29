"""Read a job posting from its link, on the hiring sites that publish postings for apps.

    Greenhouse  https://developers.greenhouse.io/job-board.html
    Lever       https://github.com/lever/postings-api
    Ashby       https://developers.ashbyhq.com/docs/public-job-posting-api
    Workable    https://help.workable.com (the widget for a company's own careers page)
    SmartRecruiters  https://developers.smartrecruiters.com/docs/posting-api

LinkedIn, Indeed and the rest don't allow it, so their links are not supported and the user
pastes the text.

The user's link is never fetched. It is only read for a company and a job id, which are
checked and placed in the address of one of the APIs above. So a link can't make this server
call anything else (an internal address, say): the attack known as SSRF.
"""

import json
import logging
import re
from collections.abc import Callable
from dataclasses import dataclass
from html import unescape
from typing import Any
from urllib.parse import parse_qs, quote, unquote, urlsplit

import httpx

from app.integrations.email_parsing import html_to_text

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 8
# Ashby answers with the company's whole board; a large one is several MB.
MAX_BYTES = 15 * 1024 * 1024

_BOARD = re.compile(r"[A-Za-z0-9][A-Za-z0-9 ._&-]{0,99}")
_NUMBER = re.compile(r"[0-9]{1,20}")
_SHORTCODE = re.compile(r"[0-9a-f]{6,20}")
_UUID = re.compile(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}")


class UnsupportedLinkError(Exception):
    """Not a posting on a site JobBear can read."""


class PostingNotFoundError(Exception):
    """The site answered, but the posting is gone or never existed."""


class PostingUnavailableError(Exception):
    """The site didn't answer, or answered something unreadable."""


@dataclass(frozen=True)
class PostingLink:
    site: str
    api_url: str
    job_id: str
    board: str


@dataclass(frozen=True)
class Posting:
    site: str
    company: str
    position: str
    location: str | None
    remote: bool
    text: str


def is_board_name(board: str) -> bool:
    return _BOARD.fullmatch(board) is not None


def parse_link(url: str) -> PostingLink:
    """Which site, company and job a link points to. UnsupportedLinkError if none we can read."""
    try:
        parts = urlsplit(url.strip())
        host = (parts.hostname or "").removeprefix("www.")
    except ValueError as e:  # "https://[": not a URL at all
        raise UnsupportedLinkError from e
    path = [unquote(piece) for piece in parts.path.split("/") if piece]
    query = {key: values[0] for key, values in parse_qs(parts.query).items()}

    if host in ("boards.greenhouse.io", "job-boards.greenhouse.io"):
        # /<company>/jobs/<id>, or the embedded form /embed/job_app?for=<company>&token=<id>
        if len(path) >= 3 and path[1] == "jobs":
            return _greenhouse(path[0], path[2])
        return _greenhouse(query.get("for", ""), query.get("token", ""))
    if host in ("jobs.lever.co", "jobs.eu.lever.co") and len(path) >= 2:
        return _lever(path[0], path[1], eu=host == "jobs.eu.lever.co")
    if host == "jobs.ashbyhq.com" and len(path) >= 2:
        return _ashby(path[0], path[1])
    if host == "apply.workable.com" and len(path) >= 3 and path[1] == "j":
        return _workable(path[0], path[2])
    if host == "jobs.smartrecruiters.com" and len(path) >= 2:
        return _smartrecruiters(path[0], path[1].split("-")[0])  # <id>-<the job's title>
    # A company's own careers page often shows a Greenhouse or Ashby posting and carries its
    # id: stripe.com/jobs/search?gh_jid=123. The company is guessed from the domain; job ids
    # belong to one company, so a wrong guess finds nothing instead of another job.
    labels = host.split(".")
    guess = labels[-2] if len(labels) >= 2 else ""
    if "gh_jid" in query:
        return _greenhouse(guess, query["gh_jid"])
    if "ashby_jid" in query:
        return _ashby(guess, query["ashby_jid"])
    raise UnsupportedLinkError


def _checked(board: str, job_id: str, id_pattern: re.Pattern[str]) -> tuple[str, str]:
    job_id = job_id.lower()
    if not is_board_name(board) or not id_pattern.fullmatch(job_id):
        raise UnsupportedLinkError
    return quote(board, safe=""), job_id


def _greenhouse(board: str, job_id: str) -> PostingLink:
    slug, job = _checked(board, job_id, _NUMBER)
    url = f"https://boards-api.greenhouse.io/v1/boards/{slug}/jobs/{job}"
    return PostingLink("Greenhouse", url, job, board)


def _lever(board: str, job_id: str, *, eu: bool) -> PostingLink:
    slug, job = _checked(board, job_id, _UUID)
    host = "api.eu.lever.co" if eu else "api.lever.co"
    return PostingLink("Lever", f"https://{host}/v0/postings/{slug}/{job}?mode=json", job, board)


def _ashby(board: str, job_id: str) -> PostingLink:
    slug, job = _checked(board, job_id, _UUID)
    url = f"https://api.ashbyhq.com/posting-api/job-board/{slug}"
    return PostingLink("Ashby", url, job, board)


def _workable(board: str, job_id: str) -> PostingLink:
    slug, job = _checked(board, job_id, _SHORTCODE)
    url = f"https://apply.workable.com/api/v1/widget/accounts/{slug}?details=true"
    return PostingLink("Workable", url, job, board)


def _smartrecruiters(board: str, job_id: str) -> PostingLink:
    slug, job = _checked(board, job_id, _NUMBER)
    url = f"https://api.smartrecruiters.com/v1/companies/{slug}/postings/{job}"
    return PostingLink("SmartRecruiters", url, job, board)


def fetch_posting(url: str, client: httpx.Client | None = None) -> Posting:
    """The posting behind a link. Raises one of the three errors above."""
    link = parse_link(url)
    data = get_json(link, client)
    try:
        posting = _READERS[link.site](link, data)
    except (KeyError, TypeError, AttributeError) as e:
        logger.warning("%s sent a posting in an unknown shape (%s)", link.site, type(e).__name__)
        raise PostingUnavailableError(link.site) from e
    if not posting.position:
        raise PostingUnavailableError(link.site)
    return posting


def get_json(link: PostingLink, client: httpx.Client | None) -> Any:
    own = client or httpx.Client(timeout=TIMEOUT_SECONDS)
    try:
        # Redirects stay off (httpx's default): the answer must come from the API itself.
        with own.stream("GET", link.api_url) as response:
            if response.status_code == 404:
                raise PostingNotFoundError(link.site)
            response.raise_for_status()
            body = bytearray()
            for chunk in response.iter_bytes():
                body += chunk
                if len(body) > MAX_BYTES:
                    raise PostingUnavailableError(link.site)
        return json.loads(body)
    except (httpx.HTTPError, ValueError) as e:
        logger.warning("%s did not answer (%s)", link.site, type(e).__name__)
        raise PostingUnavailableError(link.site) from e
    finally:
        if client is None:
            own.close()


_LIST_ITEM = re.compile(r"<li\b[^>]*>", re.IGNORECASE)


def _html_text(html: str) -> str:
    """html_to_text, with "- " before each list item so the page can show the list again."""
    text = html_to_text(_LIST_ITEM.sub(lambda tag: tag[0] + "- ", html))
    # <li><p>Python</p></li> leaves the dash on a line of its own, above its text.
    text = re.sub(r"^-\n+(?!-)", "- ", text, flags=re.MULTILINE)
    # Items written on separate lines of HTML come out with a blank line between them.
    return re.sub(r"^(- .*)\n\n(?=- )", r"\1\n", text, flags=re.MULTILINE)


def _name_from_board(board: str) -> str:
    """Lever and Ashby don't send the company's name: "acme-labs" becomes "Acme Labs"."""
    words = re.split(r"[-_ ]+", board)
    return " ".join(word if not word.islower() else word.capitalize() for word in words if word)


def _is_remote(location: str | None) -> bool:
    return "remote" in (location or "").lower()


def _read_greenhouse(link: PostingLink, job: Any) -> Posting:
    location = (job.get("location") or {}).get("name") or None
    return Posting(
        site=link.site,
        company=(job.get("company_name") or "").strip() or _name_from_board(link.board),
        position=job["title"].strip(),
        location=location,
        remote=_is_remote(location),
        text=_html_text(unescape(job.get("content") or "")),  # HTML, escaped once more
    )


def _read_lever(link: PostingLink, job: Any) -> Posting:
    location = (job.get("categories") or {}).get("location") or None
    # The requirements are in `lists`, apart from the description.
    # Some companies' postings have only the formatted version of a text.
    sections = [job.get("descriptionPlain") or _html_text(job.get("description") or "")]
    for section in job.get("lists") or []:
        sections.append(f"{section['text']}\n{_html_text(section['content'])}")
    sections.append(job.get("additionalPlain") or _html_text(job.get("additional") or ""))
    return Posting(
        site=link.site,
        company=_name_from_board(link.board),
        position=job["text"].strip(),
        location=location,
        remote=job.get("workplaceType") == "remote" or _is_remote(location),
        text="\n\n".join(section.strip() for section in sections if section.strip()),
    )


def _read_ashby(link: PostingLink, board: Any) -> Posting:
    job = next((job for job in board["jobs"] if job["id"] == link.job_id), None)
    if job is None:
        raise PostingNotFoundError(link.site)
    location = job.get("location") or None
    return Posting(
        site=link.site,
        company=_name_from_board(link.board),
        position=job["title"].strip(),
        location=location,
        remote=bool(job.get("isRemote")) or _is_remote(location),
        text=(job.get("descriptionPlain") or "").strip(),
    )


def _read_workable(link: PostingLink, board: Any) -> Posting:
    rows = [job for job in board["jobs"] if job["shortcode"].lower() == link.job_id]
    if not rows:
        raise PostingNotFoundError(link.site)
    job = rows[0]  # one row per place it is open in, the rest the same
    parts = [job.get(part) or "" for part in ("city", "state", "country")]
    location = ", ".join(part for part in parts if part) if len(rows) == 1 else ""
    return Posting(
        site=link.site,
        company=(board.get("name") or "").strip() or _name_from_board(link.board),
        position=job["title"].strip(),
        location=location or None,
        remote=bool(job.get("telecommuting")),
        text=_html_text(job.get("description") or ""),
    )


def _read_smartrecruiters(link: PostingLink, job: Any) -> Posting:
    where = job.get("location") or {}
    sections = [
        f"{section.get('title') or ''}\n{_html_text(section['text'])}".strip()
        for section in job["jobAd"]["sections"].values()
        if section.get("text")  # the videos have none
    ]
    return Posting(
        site=link.site,
        company=(job["company"].get("name") or "").strip() or _name_from_board(link.board),
        position=job["name"].strip(),
        location=where.get("fullLocation") or where.get("city") or None,
        remote=bool(where.get("remote")),
        text="\n\n".join(sections),
    )


_READERS: dict[str, Callable[[PostingLink, Any], Posting]] = {
    "Greenhouse": _read_greenhouse,
    "Lever": _read_lever,
    "Ashby": _read_ashby,
    "Workable": _read_workable,
    "SmartRecruiters": _read_smartrecruiters,
}

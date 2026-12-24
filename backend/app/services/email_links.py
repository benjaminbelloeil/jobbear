"""The links worth keeping from an application's emails: the test, the booking page, the posting.

Emails are full of other links (logos, social pages, help pages), so a link is shown when its
site says what it is. Test and interview invites often use a link of the company's own, so
those emails also show a few links nobody can name. A job's page is recognised on any site by
its address (email_applications.looks_like_posting): an ad often leads to a hiring tool.

The site is matched on the whole domain: calendly.com.evil.example is not Calendly.
"""

import re
from urllib.parse import SplitResult, urlsplit

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations.matching import ASSESSMENT_SITES, candidate_domains, is_ats
from app.models import CalendarEventKind, Email, EmailClassification
from app.schemas.email import EmailLinkKind, EmailLinkRead
from app.services.email_applications import (
    is_unfinished,
    looks_like_posting,
    on_posting_site,
    tidy_link,
)

SCHEDULING_SITES = frozenset(
    {
        "calendly.com",
        "cal.com",
        "calendar.app.google",
        "calendar.google.com",
        "goodtime.io",
        "modernloop.io",
        "savvycal.com",
    }
)
# The call itself, as opposed to a page to book one.
MEETING_SITES = frozenset(
    {"meet.google.com", "teams.microsoft.com", "teams.live.com", "zoom.us", "webex.com"}
)
SOCIAL_SITES = frozenset(
    {
        "linkedin.com",
        "facebook.com",
        "instagram.com",
        "twitter.com",
        "x.com",
        "youtube.com",
        "tiktok.com",
        "glassdoor.com",
    }
)
INVITES = frozenset({EmailClassification.OA_INVITE, EmailClassification.INTERVIEW_INVITE})
# Where candidates pick an application up again; matching.is_ats knows the sites that send email.
HIRING_SITES = frozenset({"myworkdayjobs.com"})
# What the address of a page to apply on, or to pick an application up again, tends to say.
_APPLY = re.compile(r"\b(?:apply|applications?|candidates?|resume|submission)\b", re.IGNORECASE)
MAX_OTHER_PER_EMAIL = 3
MAX_LINKS_SHOWN = 20


def _has_page(parts: SplitResult) -> bool:
    return bool(parts.path.strip("/"))


def _kind(url: str) -> EmailLinkKind | None:
    """What the link is for, OTHER if its site doesn't say, None if it is never useful."""
    parts = urlsplit(url)
    host = (parts.hostname or "").removeprefix("www.")
    sites = set(candidate_domains(host))
    if not _has_page(parts):
        return None
    if sites & SOCIAL_SITES:
        return "POSTING" if looks_like_posting(url) else None
    if sites & ASSESSMENT_SITES:
        return "ASSESSMENT"
    if sites & (SCHEDULING_SITES | MEETING_SITES):
        return "SCHEDULING"
    if on_posting_site(url) or looks_like_posting(url):
        return "POSTING"
    return "OTHER"


def finish_link(email: Email) -> str | None:
    """Where to finish the application an email says was not sent. None when that isn't clear:
    no link sends the user to read the email, a wrong one sends them somewhere else."""
    if not is_unfinished(email):
        return None
    links = [(url, _kind(url)) for url in map(tidy_link, email.links)]
    jobs = [url for url, kind in links if kind == "POSTING"]
    pages = [url for url, kind in links if kind == "OTHER"]
    apply = [url for url in pages if _APPLY.search(urlsplit(url).path)]
    hiring = [
        url
        for url in pages
        if is_ats(host := urlsplit(url).hostname or "")
        or set(candidate_domains(host)) & HIRING_SITES
    ]
    only = pages if len(pages) == 1 else []
    return next(iter(jobs or apply or hiring or only), None)


def application_links(db: Session, application_id: int) -> list[EmailLinkRead]:
    """Newest email first, each link once. The caller checks whose application it is."""
    emails = db.scalars(
        select(Email)
        .where(Email.application_id == application_id)
        .order_by(Email.received_at.desc(), Email.id.desc())
    )
    found: dict[str, EmailLinkRead] = {}
    for email in emails:
        others = 0
        guessed = False
        finish = finish_link(email)
        if finish is not None:
            found.setdefault(
                finish,
                EmailLinkRead(
                    kind="APPLICATION",
                    url=finish,
                    sender=email.sender,
                    found_at=email.received_at,
                ),
            )
            guessed = True
        for url in map(tidy_link, email.links):
            kind = _kind(url)
            if kind is None or url in found:
                continue
            if kind == "POSTING" and not on_posting_site(url):
                # The first is the job the email is about; "similar jobs" come after it.
                if guessed:
                    continue
                guessed = True
            if kind == "OTHER":
                if email.classification not in INVITES or others == MAX_OTHER_PER_EMAIL:
                    continue
                others += 1
            found[url] = EmailLinkRead(
                kind=kind, url=url, sender=email.sender, found_at=email.received_at
            )
    return list(found.values())[:MAX_LINKS_SHOWN]


def event_link(email: Email, kind: CalendarEventKind) -> str | None:
    """The page an event happens on: the test, or the call (else the page to book it).

    None when no site says so. A link we can't name is not offered as the way in.
    """
    wanted = "ASSESSMENT" if kind == CalendarEventKind.ASSESSMENT else "SCHEDULING"
    links = [url for url in email.links if _kind(url) == wanted]
    meetings = [
        url for url in links if set(candidate_domains(urlsplit(url).hostname or "")) & MEETING_SITES
    ]
    return next(iter(meetings or links), None)

"""Job descriptions: read from a posting link, or found on the company's own job board."""

import logging
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations.company_boards import find_posting
from app.integrations.job_postings import (
    Posting,
    PostingNotFoundError,
    PostingUnavailableError,
    UnsupportedLinkError,
    fetch_posting,
)
from app.integrations.posting_clues import read_clues
from app.models import Application
from app.schemas.application import MAX_POSTING_LENGTH
from app.schemas.posting import PostingRead
from app.services.email_applications import find_company

logger = logging.getLogger(__name__)

# How often find_missing looks for one job, how far back it goes, and how many it does at once:
# few, because Workable blocks a server that asks for many companies it doesn't have.
MAX_TRIES = 4
LOOK_FOR = timedelta(days=30)
MAX_PER_PASS = 20


def _text(posting: Posting) -> str | None:
    return posting.text[:MAX_POSTING_LENGTH].strip() or None


def look_up(db: Session, user_id: int, url: str) -> PostingRead:
    """Raises the errors of integrations.job_postings.fetch_posting."""
    posting = fetch_posting(url)
    company = find_company(db, user_id, posting.company)
    return PostingRead(
        site=posting.site,
        company=(company.name if company else posting.company)[:200],
        company_id=company.id if company else None,
        position=posting.position[:300],
        location=posting.location[:200] if posting.location else None,
        remote=posting.remote,
        posting_text=_text(posting),
    )


def save_posting(application: Application, now: datetime) -> None:
    """Keep the job description of an application its emails are about. No commit.

    Best effort: a site that is down must never stop an email from being sorted. What is missed
    here is looked for again by find_missing.
    """
    if application.posting_text or application.posting_tries >= MAX_TRIES:
        return
    if found := _look(application):
        _keep(application, *found, now)


def find_and_save(application: Application, now: datetime) -> bool:
    """Look for the job on the company's own board and keep its text. No commit.

    True if it was found. The link goes with it, so the user can check it is their job.
    """
    found = _search(application)
    if found:
        _keep(application, *found, now)
    return found is not None


def find_missing(db: Session, now: datetime) -> int:
    """Look again for the descriptions still missing. Returns how many were found.

    A site may have been down or refusing requests when the email arrived, and jobs the user
    typed in were never looked for. Each application gets MAX_TRIES. Commits after each one, so
    a failure loses nothing and no row stays locked during the requests.
    """
    ids = db.scalars(
        select(Application.id)
        .where(
            Application.posting_text.is_(None),
            Application.posting_tries < MAX_TRIES,
            Application.created_at > now - LOOK_FOR,
        )
        .order_by(Application.posting_tries, Application.id.desc())
        .limit(MAX_PER_PASS)
    ).all()
    count = 0
    for application_id in ids:
        try:
            application = db.get(Application, application_id)
            if application is None:  # deleted meanwhile
                continue
            application.posting_tries += 1
            db.commit()
            found = _look(application)
            # Looking takes seconds: the user may have pasted the text or deleted the application.
            application = db.get(Application, application_id, populate_existing=True)
            if found and application and not application.posting_text:
                _keep(application, *found, now)
                count += 1
            db.commit()
        except Exception:
            db.rollback()
            logger.exception("Looking for the posting of application %s failed", application_id)
    return count


def forget_posting(application: Application) -> None:
    """The user removed the description: it was another job's. Don't bring it back. No commit."""
    if application.posting_source_url and application.job_url == application.posting_source_url:
        application.job_url = None  # found together with the text, so just as wrong
    application.posting_text = None
    application.posting_saved_at = None
    application.posting_source_url = None
    application.posting_tries = MAX_TRIES


def _look(application: Application) -> tuple[Posting, str | None] | None:
    """The job from its link, or from the company's board for a link we can't read (LinkedIn)
    or a posting that was taken down and put up again."""
    try:
        return fetch_posting(application.job_url or ""), None
    except (UnsupportedLinkError, PostingNotFoundError):
        return _search(application)
    except PostingUnavailableError as e:
        logger.info("Application %s: no posting text (%s)", application.id, type(e).__name__)
        return None


def _search(application: Application) -> tuple[Posting, str] | None:
    company = application.company.name
    return find_posting(
        company,
        application.position,
        application.location,
        any_place=not application.location,
        clues=read_clues(
            company,
            [email.sender for email in application.emails],
            [link for email in application.emails for link in email.links],
        ),
    )


def _keep(application: Application, posting: Posting, source: str | None, now: datetime) -> None:
    application.posting_text = _text(posting)
    application.posting_saved_at = now if application.posting_text else None
    application.location = application.location or (posting.location or "")[:200] or None
    application.remote = application.remote or posting.remote
    if source and len(source) <= 1000:
        application.posting_source_url = source
        application.job_url = application.job_url or source

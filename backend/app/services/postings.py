"""Job descriptions: read from a posting link, or found on the company's own job board."""

import logging
from datetime import datetime

from sqlalchemy.orm import Session

from app.integrations.company_boards import find_posting
from app.integrations.job_postings import (
    Posting,
    PostingNotFoundError,
    PostingUnavailableError,
    UnsupportedLinkError,
    fetch_posting,
)
from app.models import Application
from app.schemas.application import MAX_POSTING_LENGTH
from app.schemas.posting import PostingRead
from app.services.email_applications import find_company

logger = logging.getLogger(__name__)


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
    """Keep the job description of an application added from email. No commit.

    From its link, or for a link we can't read (LinkedIn), from the company's own job board.

    Best effort: a site that is down must never stop an email from being sorted, and the
    user can still fetch or paste the description on the application's page.
    """
    if application.posting_text:
        return
    try:
        posting = fetch_posting(application.job_url or "")
    except UnsupportedLinkError:
        find_and_save(application, now)
        return
    except (PostingNotFoundError, PostingUnavailableError) as e:
        logger.info("Application %s: no posting text (%s)", application.id, type(e).__name__)
        return
    _keep(application, posting, now)


def find_and_save(application: Application, now: datetime) -> bool:
    """Look for the job on the company's own board and keep its text. No commit.

    True if it was found. The link goes with it, so the user can check it is their job.
    """
    found = find_posting(application.company.name, application.position, application.location)
    if found is None:
        return False
    posting, link = found
    _keep(application, posting, now)
    application.posting_source_url = link[:1000]
    return True


def _keep(application: Application, posting: Posting, now: datetime) -> None:
    application.posting_text = _text(posting)
    application.posting_saved_at = now if application.posting_text else None
    application.location = application.location or (posting.location or "")[:200] or None
    application.remote = application.remote or posting.remote

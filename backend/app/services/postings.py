"""Use what a posting link says: to fill in a form, or an application added from email."""

import logging
from datetime import datetime

from sqlalchemy.orm import Session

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


def save_posting_from_link(application: Application, now: datetime) -> None:
    """Keep the job description of an application added from email. No commit.

    Best effort: a site that is down must never stop an email from being sorted, and the
    user can still fetch or paste the description on the application's page.
    """
    if not application.job_url or application.posting_text:
        return
    try:
        posting = fetch_posting(application.job_url)
    except (UnsupportedLinkError, PostingNotFoundError, PostingUnavailableError) as e:
        logger.info("Application %s: no posting text (%s)", application.id, type(e).__name__)
        return
    application.posting_text = _text(posting)
    application.posting_saved_at = now if application.posting_text else None
    application.location = application.location or (posting.location or "")[:200] or None
    application.remote = application.remote or posting.remote

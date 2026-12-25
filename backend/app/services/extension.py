"""The browser extension: which browsers may save jobs, and saving a job without repeating it.

A confirmation email may have added the job before the user presses Save, or arrive after. Later
emails find a saved application by themselves (services.email_applications.find_or_add). This
covers the other order: `already_saved` finds the application, the panel shows it, and
`save_job` completes it instead of adding a second one.
"""

import hashlib
from datetime import UTC, datetime, timedelta
from urllib.parse import urlsplit

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations.company_boards import find_posting
from app.integrations.job_postings import (
    PostingNotFoundError,
    PostingUnavailableError,
    UnsupportedLinkError,
    fetch_posting,
)
from app.integrations.matching import OPEN_STATUSES, candidate_domains
from app.models import (
    Application,
    ApplicationSource,
    ApplicationStatus,
    Company,
    EventSource,
    ExtensionConnection,
    StatusEvent,
    User,
)
from app.schemas.application import MAX_POSTING_LENGTH
from app.schemas.extension import JobSave, JobSeen, PostingFound
from app.services.email_applications import (
    JOB_BOARDS,
    find_company,
    on_posting_site,
    same_role,
    tidy_link,
)
from app.services.resumes import default_resume_id
from app.services.status_rules import default_next_action

# A browser that connects again leaves its old row behind; this keeps them from piling up.
MAX_CONNECTIONS = 10

# How long the panel may take back what it saved. After that it is done on the website.
UNDO_WINDOW = timedelta(hours=1)


def connect(db: Session, user: User, key_hash: str) -> ExtensionConnection | None:
    """Let the extension holding this key save jobs for `user`. None if the key is taken."""
    existing = db.scalar(
        select(ExtensionConnection).where(ExtensionConnection.key_hash == key_hash)
    )
    if existing is not None:
        return existing if existing.user_id == user.id else None
    for old in connections(db, user)[MAX_CONNECTIONS - 1 :]:
        db.delete(old)
    connection = ExtensionConnection(user_id=user.id, key_hash=key_hash)
    db.add(connection)
    db.commit()
    return connection


def connections(db: Session, user: User) -> list[ExtensionConnection]:
    """The user's connected browsers, newest first."""
    rows = select(ExtensionConnection).where(ExtensionConnection.user_id == user.id)
    return list(db.scalars(rows.order_by(ExtensionConnection.id.desc())))


def connection_for(db: Session, key: str) -> ExtensionConnection | None:
    key_hash = hashlib.sha256(key.encode()).hexdigest()
    return db.scalar(select(ExtensionConnection).where(ExtensionConnection.key_hash == key_hash))


def _on_linkedin(link: str) -> bool:
    """A LinkedIn job's own link, as tidy_link writes it."""
    return tidy_link(link).startswith("https://www.linkedin.com/jobs/view/")


def already_saved(db: Session, user: User, job: JobSeen) -> Application | None:
    """The user's open application for this job: the same link, or the same company and role.

    Two LinkedIn links with different numbers are two jobs, whatever they are called.
    """
    applications = db.scalars(
        select(Application)
        .where(Application.user_id == user.id, Application.status.in_(OPEN_STATUSES))
        .order_by(Application.applied_at.desc(), Application.id.desc())
    ).all()
    link = tidy_link(job.job_url) if job.job_url else ""
    if link:
        for application in applications:
            if application.job_url and tidy_link(application.job_url) == link:
                return application
    company = find_company(db, user.id, job.company) if job.company.strip() else None
    if company is None:
        return None
    same = [
        application
        for application in applications
        if application.company_id == company.id
        and same_role(application.position, job.position)
        and not (_on_linkedin(link) and _on_linkedin(application.job_url or ""))
    ]
    # Two that fit: neither is surely this one.
    return same[0] if len(same) == 1 else None


def look_for_posting(job: JobSeen) -> PostingFound | None:
    """The job's description, from its own link or the company's own job board."""
    source_url = None
    try:
        posting = fetch_posting(job.job_url or "")
    except UnsupportedLinkError:
        # The user sees what was found before saving it, so an unknown place is no obstacle.
        found = find_posting(job.company, job.position, job.location, any_place=not job.location)
        if found is None:
            return None
        posting, source_url = found
    except (PostingNotFoundError, PostingUnavailableError):
        return None
    text = posting.text[:MAX_POSTING_LENGTH].strip()
    if not text:
        return None
    return PostingFound(
        posting_text=text,
        location=(posting.location or "")[:200] or None,
        remote=posting.remote,
        source_url=source_url[:1000] if source_url else None,
    )


def _source(job_url: str | None) -> ApplicationSource:
    domains = set(candidate_domains(urlsplit(job_url or "").hostname or ""))
    if "linkedin.com" in domains:
        return ApplicationSource.LINKEDIN
    if not domains or domains & JOB_BOARDS:
        return ApplicationSource.OTHER
    if on_posting_site(job_url or ""):
        return ApplicationSource.ATS
    return ApplicationSource.COMPANY_SITE


def save_job(db: Session, user: User, job: JobSave, existing: Application | None) -> Application:
    """Add the job, or fill in what `existing` is missing. What it already has is kept."""
    now = datetime.now(UTC)
    job_url = tidy_link(job.job_url) if job.job_url else None
    location = (job.location or "").strip() or None
    if existing is not None:
        existing.job_url = existing.job_url or job_url
        existing.location = existing.location or location
        existing.remote = existing.remote or job.remote
        if job.posting_text and not existing.posting_text:
            existing.posting_text = job.posting_text
            existing.posting_saved_at = now
            existing.posting_source_url = job.posting_source_url
        db.commit()
        return existing

    name = " ".join(job.company.split())
    company = find_company(db, user.id, name) or Company(user_id=user.id, name=name)
    application = Application(
        user_id=user.id,
        company=company,
        position=" ".join(job.position.split()),
        job_url=job_url,
        location=location,
        remote=job.remote,
        source=_source(job_url),
        status=ApplicationStatus.APPLIED,
        next_action=default_next_action(ApplicationStatus.APPLIED),
        applied_at=job.applied_at,
        resume_id=default_resume_id(db, user.id),
        last_activity_at=now,
        posting_text=job.posting_text,
        posting_saved_at=now if job.posting_text else None,
        posting_source_url=job.posting_source_url if job.posting_text else None,
    )
    application.status_events.append(
        StatusEvent(
            from_status=None, to_status=ApplicationStatus.APPLIED, source=EventSource.MANUAL
        )
    )
    db.add(application)
    db.commit()
    return application


def can_undo(application: Application, now: datetime) -> bool:
    """Just added, and nothing has happened to it since.

    A click on the bear saves at once, so it needs an undo. These limits keep the extension's
    key from ever deleting an application with a history.
    """
    return (
        now - application.created_at < UNDO_WINDOW
        and len(application.status_events) <= 1
        and not application.emails
        and not application.notes
    )


def remove_posting(db: Session, application: Application) -> None:
    """The description found for it was another job's."""
    application.posting_text = None
    application.posting_saved_at = None
    application.posting_source_url = None
    db.commit()

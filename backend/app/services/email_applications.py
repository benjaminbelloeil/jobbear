"""Turn an "application received" email into an application, without typing anything.

The sync calls find_or_add for each email it has classified. A confirmation the AI is sure
about, that names the company and the role, becomes an application in APPLIED, dated when the
email arrived. The Inbox's "Add application" button uses add_application too, with whatever
the user corrected.

Only CONFIRMATION adds one by itself. An unmatched interview or test invite may come from a
recruiter the user never applied to, and its date is not the day they applied, so the Inbox
asks (with the details filled in).

Rules that keep wrong applications out:
    - The company and the role must appear in the email itself (_appears). The AI can make a
      name up; the email's text can't.
    - An open application for the same role at that company is linked, never repeated.
    - An open application for another role at that company: ask. It may be a second
      application, or the same one under the title the user typed.
    - Only closed applications there: this is a new one (they applied again).
"""

from datetime import date
from urllib.parse import urlsplit

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations.classifier import ClassificationResult
from app.integrations.matching import (
    OPEN_STATUSES,
    candidate_domains,
    is_ats,
    sender_domain,
)
from app.models import (
    Application,
    ApplicationSource,
    ApplicationStatus,
    Company,
    Email,
    EmailClassification,
    EventSource,
    StatusEvent,
)
from app.services.resumes import default_resume_id
from app.services.status_rules import default_next_action

# Hosts whose links are one job posting, e.g. jobs.lever.co/<company>/<id>.
POSTING_HOSTS = (
    "boards.greenhouse.io",
    "job-boards.greenhouse.io",
    "job-boards.eu.greenhouse.io",
    "jobs.lever.co",
    "jobs.eu.lever.co",
    "jobs.ashbyhq.com",
    "jobs.smartrecruiters.com",
    "apply.workable.com",
)
JOB_BOARDS = frozenset({"indeed.com", "glassdoor.com", "wellfound.com"})
# Endings that differ between how people and emails write one company's name.
_LEGAL_ENDINGS = ("inc", "llc", "ltd", "gmbh", "ag", "corp", "corporation")


def _words(text: str) -> list[str]:
    """Lowercase words, punctuation dropped: "Engineer, Backend (m/f)" -> engineer backend m f."""
    return "".join(ch if ch.isalnum() else " " for ch in text.casefold()).split()


def _appears(phrase: str, text: str) -> bool:
    """True if the phrase's words stand together in the text, whatever the punctuation."""
    words = _words(phrase)
    return bool(words) and f" {' '.join(words)} " in f" {' '.join(_words(text))} "


def _company_key(name: str) -> str:
    words = _words(name)
    if len(words) > 1 and words[-1] in _LEGAL_ENDINGS:
        words.pop()
    return "".join(words)


def _same_role(a: str, b: str) -> bool:
    """ "Backend Engineer" and "Backend Engineer (Python)" are one role; one contains the other."""
    return _appears(a, b) or _appears(b, a)


def find_company(db: Session, user_id: int, name: str) -> Company | None:
    """The user's company with this name, ignoring case, punctuation and "Inc."."""
    key = _company_key(name)
    companies = db.scalars(select(Company).where(Company.user_id == user_id).order_by(Company.id))
    return next((company for company in companies if _company_key(company.name) == key), None)


def _open_applications(db: Session, company: Company) -> list[Application]:
    return list(
        db.scalars(
            select(Application).where(
                Application.company_id == company.id, Application.status.in_(OPEN_STATUSES)
            )
        )
    )


def _company_domain(name: str, sender: str) -> str | None:
    """The sender's domain if it carries the company's name (stripe.com for Stripe).

    Later emails are matched on it, so a wrong one would send them to the wrong application.
    A hiring tool's domain, or a person's own gmail.com, never qualifies.
    """
    domain = sender_domain(sender)
    if domain is None or is_ats(domain):
        return None
    key = _company_key(name)
    return next(
        (d for d in candidate_domains(domain) if _company_key(d.split(".")[0]) == key), None
    )


def _source(sender: str) -> ApplicationSource:
    domain = sender_domain(sender)
    parents = set(candidate_domains(domain)) if domain else set()
    if "linkedin.com" in parents:
        return ApplicationSource.LINKEDIN
    if parents & JOB_BOARDS:
        return ApplicationSource.OTHER
    if domain and is_ats(domain):
        return ApplicationSource.ATS
    return ApplicationSource.COMPANY_SITE


def _posting_link(links: list[str]) -> str | None:
    for link in links:
        parts = urlsplit(link)
        # At least /<company>/<job>: the company's own page is not a posting.
        if parts.hostname in POSTING_HOSTS and len(parts.path.strip("/").split("/")) >= 2:
            return link if len(link) <= 1000 else None
    return None


def add_application(
    db: Session,
    email: Email,
    *,
    company_name: str,
    position: str,
    location: str | None = None,
    applied_at: date | None = None,
) -> Application:
    """Create the application this email is about and link the email to it. No commit.

    The company is reused if the user already has it. The first status event is dated when
    the email arrived and points to the email, like any other change an email causes.
    """
    company = find_company(db, email.user_id, company_name)
    if company is None:
        company = Company(
            user_id=email.user_id,
            name=company_name,
            domain=_company_domain(company_name, email.sender),
        )
        db.add(company)
    application = Application(
        user_id=email.user_id,
        company=company,
        position=position,
        location=location,
        remote=location is not None and "remote" in _words(location),
        job_url=_posting_link(email.links),
        source=_source(email.sender),
        status=ApplicationStatus.APPLIED,
        next_action=default_next_action(ApplicationStatus.APPLIED),
        applied_at=applied_at or email.received_at.date(),
        resume_id=default_resume_id(db, email.user_id),
        last_activity_at=email.received_at,
    )
    application.status_events.append(
        StatusEvent(
            from_status=None,
            to_status=ApplicationStatus.APPLIED,
            source=EventSource.EMAIL,
            occurred_at=email.received_at,
            email_id=email.id,
        )
    )
    db.add(application)
    email.application = application
    db.flush()  # the next email in this pass must be able to match it
    return application


def find_or_add(
    db: Session,
    email: Email,
    matched: Application | None,
    result: ClassificationResult,
    threshold: float,
) -> tuple[Application | None, bool]:
    """The application a classified email belongs to, and whether it was just created.

    `matched` is what the sender and subject alone found (integrations.matching). Anything
    but a sure confirmation naming a company and a role keeps that match.
    """
    company_name, position = result.company_guess, result.position_guess
    if (
        result.classification != EmailClassification.CONFIRMATION
        or result.confidence < threshold
        or not company_name
        or not position
        or email.application_id is not None  # linked before: never move it
        or (matched is not None and matched.status not in OPEN_STATUSES)  # old mail: history
    ):
        return matched, False
    text = f"{email.sender}\n{email.subject}\n{email.body_text or email.snippet or ''}"
    if not (_appears(company_name, text) and _appears(position, text)):
        return matched, False

    company = matched.company if matched else find_company(db, email.user_id, company_name)
    open_ones = _open_applications(db, company) if company else []
    same = [app for app in open_ones if _same_role(app.position, position)]
    if len(same) == 1:
        return same[0], False
    if open_ones:
        return None, False
    application = add_application(
        db, email, company_name=company_name, position=position, location=result.location_guess
    )
    return application, True

"""One job under two company names: find the application by where its link leads.

An agency or a job ad often hands over to the employer's own site. The agency's email links to
jobs.employer.ai, and from then on the employer writes from employer.ai under a name the user
never saved. Matching by company (integrations.matching) can't connect the two, so the same job
would be asked about, or added, twice.

Two things must both hold:
    - one side links to the site the other side writes from;
    - the role is the same, as the user saved it or as an earlier email wrote it.

It only finds the application. Whether the email may change its status is still decided by
known_sender, so the first email under a new name waits for the user.

A hiring platform often says no without naming the job or the employer ("we did not find a match
at this time"). suggested_application then goes by the site alone, but only to fill in the Inbox's
answer: such an email may be about the user's profile there, so it never links itself.
"""

from collections import defaultdict
from urllib.parse import urlsplit

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.integrations.classifier import status_for_classification
from app.integrations.email_parsing import email_address
from app.integrations.matching import (
    FREE_MAIL,
    OPEN_STATUSES,
    candidate_domains,
    closed_before,
    is_ats,
    is_shared_ending,
    sender_domain,
)
from app.models import Application, Email, StatusEvent
from app.services.email_applications import (
    add_application,
    appears,
    email_text,
    is_unfinished,
    same_role,
)
from app.services.email_links import HIRING_SITES, SOCIAL_SITES, finish_link
from app.services.job_numbers import is_another_job, job_number, own_numbers

# Sites many companies share: a link there doesn't say whose job it is.
_SHARED_SITES = SOCIAL_SITES | HIRING_SITES | FREE_MAIL


def _sites(domain: str | None) -> set[str]:
    """The domain and its parents, without the ones that belong to nobody in particular."""
    if not domain or is_ats(domain):
        return set()
    sites = set(candidate_domains(domain))
    if sites & _SHARED_SITES:
        return set()
    return {site for site in sites if not is_shared_ending(site)}


def _linked_sites(url: str | None) -> set[str]:
    return _sites(urlsplit(url).hostname) if url else set()


def application_by_link(db: Session, email: Email, position: str | None) -> Application | None:
    """The user's one open application this email shares a site and a role with, or None."""
    if not position or not appears(position, email_text(email)):
        return None
    return _only_one_sharing_a_site(db, email, position)


def suggested_application(db: Session, email: Email) -> Application | None:
    """The application to offer in the Inbox for an email nothing matched, or None.

    Without a role, only for news (a test, an interview, a rejection, an offer): a receipt that
    names no role is most likely about an application that isn't saved yet.
    """
    position = email.position_guess
    if position and appears(position, email_text(email)):
        return _only_one_sharing_a_site(db, email, position)
    if email.classification is None or status_for_classification(email.classification) is None:
        return None
    return _only_one_sharing_a_site(db, email, None)


def _only_one_sharing_a_site(db: Session, email: Email, position: str | None) -> Application | None:
    """The one open application with a link between the two sites. `position` None = any role."""
    writes_from = _sites(sender_domain(email.sender))
    leads_to = _linked_sites(finish_link(email))
    if not writes_from and not leads_to:
        return None

    # Roles first, without the emails' text: this also runs each time the Inbox loads.
    rows = db.execute(
        select(Application.id, Application.position, Email.position_guess)
        .outerjoin(Email, Email.application_id == Application.id)
        .where(Application.user_id == email.user_id, Application.status.in_(OPEN_STATUSES))
    )
    roles: dict[int, set[str]] = defaultdict(set)
    for application_id, saved, read in rows:
        roles[application_id] |= {role for role in (saved, read) if role}

    found = []
    for application_id, names in roles.items():
        if position and not any(same_role(name, position) for name in names):
            continue
        application = db.get_one(Application, application_id)
        if is_another_job(email, application):
            continue
        others = [other for other in application.emails if other.id != email.id]
        links = _linked_sites(application.job_url)
        links = links.union(*(_linked_sites(finish_link(other)) for other in others))
        senders = set[str]().union(*(_sites(sender_domain(other.sender)) for other in others))
        if writes_from & links or leads_to & senders:
            found.append(application)
    return found[0] if len(found) == 1 else None


def _with_same_number(db: Session, email: Email, *, linked: bool) -> list[Email]:
    """The user's other emails from this sender with this email's job number, oldest first."""
    number = job_number(email)
    if number is None:
        return []
    found = db.scalars(
        select(Email)
        .where(
            Email.user_id == email.user_id,
            Email.id != email.id,
            Email.application_id.is_not(None) if linked else Email.application_id.is_(None),
            or_(
                *(
                    column.icontains(number, autoescape=True)
                    for column in (Email.subject, Email.body_text, Email.snippet)
                )
            ),
        )
        .order_by(Email.received_at, Email.id)
    )
    sender = email_address(email.sender)
    return [
        other
        for other in found
        if job_number(other) == number and email_address(other.sender) == sender
    ]


def _earlier_with_same_number(db: Session, email: Email) -> list[Email]:
    """Linked emails from the same employer that carry this email's job number, oldest first."""
    return [
        other
        for other in _with_same_number(db, email, linked=True)
        if other.application is not None and _same_employer(email, other.application)
    ]


def waiting_reminders(db: Session, email: Email, application: Application) -> list[Email]:
    """The "not finished" emails about this email's job that still wait in the Inbox.

    Only if the number is the application's own: a title alone can't say which job it is.
    """
    if job_number(email) not in own_numbers(application):
        return []
    return [
        other
        for other in _with_same_number(db, email, linked=False)
        if other.reviewed_at is None
        and other.processed_at is not None
        and is_unfinished(other)
        and _same_employer(other, application)
    ]


def _same_employer(email: Email, application: Application) -> bool:
    """Many companies send from no-reply@greenhouse.io, and two of them can use one number. So an
    email from such a site must name the company. Any other address is one employer's own."""
    domain = sender_domain(email.sender)
    shared = domain is None or is_ats(domain) or domain in FREE_MAIL
    return not shared or appears(application.company.name, email_text(email))


def application_by_number(db: Session, email: Email) -> Application | None:
    """The one application with this email's job number.

    A closed one only for an email from before it closed: a newer one can be about applying
    again, which is a new application (the same rule as in integrations.matching).
    """
    number = job_number(email)
    found = {
        other.application
        for other in _earlier_with_same_number(db, email)
        if other.application is not None
        and number in own_numbers(other.application)
        and (
            other.application.status in OPEN_STATUSES
            or closed_before(other.application, email.received_at)
        )
    }
    return found.pop() if len(found) == 1 else None


def split_off(db: Session, email: Email, position: str | None) -> Application | None:
    """Give an unfinished job its own application if it was folded into another job's. No commit.

    "Keep track of your application" emails for jobs with alike titles used to land on one
    application. When the company then says one of those jobs isn't finished, there is nothing to
    put "finish it" on, so the job is taken out, with the emails that carry its number.

    Only what the sync put together by itself: an email the user linked, or one that changed the
    status, stays where it is. None = nothing to take out, so the Inbox asks.
    """
    if not is_unfinished(email) or not position or not appears(position, email_text(email)):
        return None
    earlier = _earlier_with_same_number(db, email)
    if not earlier or any(
        other.application is None
        or other.reviewed_at is not None
        or not is_another_job(email, other.application)
        for other in earlier
    ):
        return None
    ids = [other.id for other in earlier]
    if db.scalar(select(StatusEvent.id).where(StatusEvent.email_id.in_(ids)).limit(1)):
        return None
    first = earlier[0]
    assert first.application is not None  # checked above; narrows the type
    application = add_application(
        db, first, company_name=first.application.company.name, position=position
    )
    for other in earlier:
        other.application = application
    return application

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
"""

from collections import defaultdict
from urllib.parse import urlsplit

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations.matching import (
    FREE_MAIL,
    OPEN_STATUSES,
    candidate_domains,
    is_ats,
    sender_domain,
)
from app.models import Application, Email
from app.services.email_applications import appears, email_text, same_role
from app.services.email_links import HIRING_SITES, SOCIAL_SITES, finish_link

# Sites many companies share: a link there doesn't say whose job it is.
_SHARED_SITES = SOCIAL_SITES | HIRING_SITES | FREE_MAIL
# The first half of endings like co.uk and com.mx, which are not anyone's site.
_ENDINGS = frozenset({"ac", "co", "com", "edu", "gob", "gov", "net", "org"})


def _sites(domain: str | None) -> set[str]:
    """The domain and its parents, without the ones that belong to nobody in particular."""
    if not domain or is_ats(domain):
        return set()
    sites = set(candidate_domains(domain))
    if sites & _SHARED_SITES:
        return set()
    return {site for site in sites if site.count(".") > 1 or site.partition(".")[0] not in _ENDINGS}


def _linked_sites(url: str | None) -> set[str]:
    return _sites(urlsplit(url).hostname) if url else set()


def application_by_link(db: Session, email: Email, position: str | None) -> Application | None:
    """The user's one open application this email shares a site and a role with, or None."""
    if not position or not appears(position, email_text(email)):
        return None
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
        if not any(same_role(name, position) for name in names):
            continue
        application = db.get_one(Application, application_id)
        others = [other for other in application.emails if other.id != email.id]
        links = _linked_sites(application.job_url)
        links = links.union(*(_linked_sites(finish_link(other)) for other in others))
        senders = set[str]().union(*(_sites(sender_domain(other.sender)) for other in others))
        if writes_from & links or leads_to & senders:
            found.append(application)
    return found[0] if len(found) == 1 else None

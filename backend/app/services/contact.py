"""Who to write to about an application.

In this order, the surest first (find_contact):
    1. someone at the company who wrote about it (contact_address);
    2. the address the user typed for the company;
    3. a hiring address written in the saved job posting;
    4. one on the company's website (integrations.company_site). Searching it takes seconds, so
       it is a request of its own and the result is kept on the company.

None is ever guessed. A wrong address is worse than none (the user can type one), so one from an
email counts only if:
    - a person can read it: no no-reply mailbox, hiring tool or test site;
    - it is at the company's saved domain, or from a sender the user handled in the Inbox. The
      company's name in the address is not enough: anyone can own nimbus.somewhere.com;
    - the email comes from someone who would write about this application (known_sender).

The Reply-To is tried before the sender: hiring tools send from no-reply and put the recruiter
there. The sender can write anything in it, so the same rules apply.
"""

from collections.abc import Mapping
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.orm import Session

from app.integrations.company_site import (
    SiteRefusedError,
    addresses_in,
    automatic_mailbox,
    find_address,
    hiring_address,
    site_host,
)
from app.integrations.email_parsing import email_address
from app.integrations.matching import (
    ASSESSMENT_SITES,
    FREE_MAIL,
    candidate_domains,
    is_ats,
    sender_domain,
)
from app.models import Application, Company
from app.schemas.application import ContactRead, ContactSource
from app.services.email_applications import at_saved_domain, known_sender, vouched_for

# A website without an address may get one, but not today.
SEARCH_AGAIN_AFTER = timedelta(days=30)


def _read_by_someone(header: str) -> bool:
    domain = sender_domain(header)
    if domain is None or is_ats(domain) or set(candidate_domains(domain)) & ASSESSMENT_SITES:
        return False
    return not automatic_mailbox(email_address(header))


def _trusted(header: str, application: Application) -> bool:
    domain = sender_domain(header)
    return domain is not None and (
        at_saved_domain(domain, application.company)
        or vouched_for(header, application, confirmed_only=True)
    )


def contact_address(application: Application) -> str | None:
    """The newest address that belongs to someone at the company, or None."""
    for email in sorted(application.emails, key=lambda e: (e.received_at, e.id), reverse=True):
        if not known_sender(email, application):
            continue
        for header in (email.reply_to, email.sender):
            if header and _read_by_someone(header) and _trusted(header, application):
                return email_address(header)
    return None


def _in_posting(application: Application) -> str | None:
    """A hiring mailbox in the job description: "Questions? Write to jobs@acme.com"."""
    for address in addresses_in(application.posting_text or ""):
        if (
            hiring_address(address)
            and _read_by_someone(address)
            and sender_domain(address) not in FREE_MAIL
        ):
            return address
    return None


def _website(company: Company) -> str | None:
    """The company's website, unless what is saved is a hiring tool's or a mail provider's."""
    return _site_of(company.website, company.domain)


def _site_of(website: str | None, domain: str | None) -> str | None:
    for saved in (website, domain):
        host = site_host(saved) if saved else None
        if host and not is_ats(host) and not set(candidate_domains(host)) & FREE_MAIL:
            return host
    return None


def _searched_lately(company: Company, now: datetime) -> bool:
    return (
        company.contact_searched_at is not None
        and now - company.contact_searched_at < SEARCH_AGAIN_AFTER
    )


def find_contact(application: Application, now: datetime | None = None) -> ContactRead:
    """The best address known already. Opens nothing."""
    company = application.company
    if address := contact_address(application):
        return ContactRead(address=address, source=ContactSource.EMAIL)
    if company.contact_email and company.contact_page is None:
        return ContactRead(address=company.contact_email, source=ContactSource.SAVED)
    if address := _in_posting(application):
        return ContactRead(address=address, source=ContactSource.POSTING)
    if company.contact_email:
        return ContactRead(
            address=company.contact_email, source=ContactSource.WEBSITE, page=company.contact_page
        )
    return ContactRead(
        address=None,
        can_search=_website(company) is not None
        and not _searched_lately(company, now or datetime.now(UTC)),
    )


def search_website(db: Session, application: Application) -> ContactRead:
    """Look for an address on the company's website, unless one is known or it was just done."""
    known = find_contact(application)
    company = application.company
    website = _website(company)
    if not known.can_search or website is None:
        return known
    # The search takes seconds: give the connection back, so a few slow websites can't use up
    # the database's connections.
    company_id, application_id = company.id, application.id
    db.commit()
    try:
        found = find_address(website)
    except SiteRefusedError:
        found = None
    fresh = db.get(Company, company_id, with_for_update=True, populate_existing=True)
    if fresh is None:  # deleted meanwhile
        return ContactRead(address=None)
    if _website(fresh) == website:  # else the user corrected it, and this is the old one's
        fresh.contact_searched_at = datetime.now(UTC)
        if found is not None and fresh.contact_email is None:  # they may have typed one meanwhile
            fresh.contact_email, fresh.contact_page = found.address, found.page[:1000]
    db.commit()
    # Read again: meanwhile the application may have moved to another company, or be gone.
    db.expire(application)
    current = db.get(Application, application_id)
    return find_contact(current) if current else ContactRead(address=None)


def forget_old_website(company: Company, changes: Mapping[str, Any]) -> None:
    """Before saving `changes`: an address found on another website is no longer the company's.

    One the user typed stays.
    """
    website = changes.get("website", company.website)
    domain = changes.get("domain", company.domain)
    if _site_of(website, domain) == _website(company):  # maybe written another way
        return
    company.contact_searched_at = None
    if company.contact_page is not None:
        company.contact_email = company.contact_page = None


def save_contact(db: Session, application: Application, address: str) -> ContactRead:
    """Keep the address the user typed, for every application at this company."""
    # Locked and read again: a website search may be saving what it found right now.
    company = db.get_one(
        Company, application.company_id, with_for_update=True, populate_existing=True
    )
    company.contact_email, company.contact_page = address.lower(), None
    db.commit()
    return find_contact(application)

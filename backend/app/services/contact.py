"""Who to write to about an application, from the emails it already has.

JobBear doesn't send anything: the page opens a draft in the user's own mailbox, so the company
gets an email from the person who applied.

A wrong address is worse than none (the user can type one), so an address counts only if:
    - a person can read it: no no-reply mailbox, hiring tool or test site;
    - it is at the company's saved domain, or from a sender the user handled in the Inbox. The
      company's name in the address is not enough: anyone can own nimbus.somewhere.com;
    - the email comes from someone who would write about this application (known_sender).

The Reply-To is tried before the sender: hiring tools send from no-reply and put the recruiter
there. The sender can write anything in it, so the same rules apply.
"""

from app.integrations.email_parsing import email_address
from app.integrations.matching import ASSESSMENT_SITES, candidate_domains, is_ats, sender_domain
from app.models import Application
from app.services.email_applications import at_saved_domain, known_sender, vouched_for

# Found anywhere in the part before the @, punctuation dropped: "careers.no-reply".
_AUTOMATIC = ("noreply", "donotreply", "notification", "mailerdaemon", "postmaster")


def _read_by_someone(header: str) -> bool:
    domain = sender_domain(header)
    if domain is None or is_ats(domain) or set(candidate_domains(domain)) & ASSESSMENT_SITES:
        return False
    mailbox = "".join(ch for ch in email_address(header).split("@")[0] if ch.isalnum())
    return not any(word in mailbox for word in _AUTOMATIC)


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

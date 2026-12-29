"""Who to write to about an application, from the emails it already has.

JobBear doesn't send anything: the page opens a draft in the user's own mailbox, so the company
gets an email from the person who applied.

A wrong address is worse than none (the user can type one), so an address counts only if:
    - a person can read it: no no-reply mailbox, hiring tool or test site;
    - it is the sender's own, and they would write about this application (known_sender); or it is
      the Reply-To of such an email, at the company's own domain. Hiring tools send from no-reply
      and put the recruiter there, but the sender can write anything in that field.
"""

from app.integrations.email_parsing import email_address
from app.integrations.matching import ASSESSMENT_SITES, candidate_domains, is_ats, sender_domain
from app.models import Application
from app.services.email_applications import at_company, known_sender

# Found anywhere in the part before the @, punctuation dropped: "careers.no-reply".
_AUTOMATIC = ("noreply", "donotreply", "notification", "mailerdaemon", "postmaster")


def _read_by_someone(header: str) -> bool:
    domain = sender_domain(header)
    if domain is None or is_ats(domain) or set(candidate_domains(domain)) & ASSESSMENT_SITES:
        return False
    mailbox = "".join(ch for ch in email_address(header).split("@")[0] if ch.isalnum())
    return not any(word in mailbox for word in _AUTOMATIC)


def contact_address(application: Application) -> str | None:
    """The newest address that belongs to someone at the company, or None."""
    for email in sorted(application.emails, key=lambda e: (e.received_at, e.id), reverse=True):
        if not known_sender(email, application):
            continue
        # Reply-To first: it is where the sender wants the answer.
        if email.reply_to and _read_by_someone(email.reply_to):
            domain = sender_domain(email.reply_to)
            if domain and at_company(domain, application.company):
                return email_address(email.reply_to)
        if _read_by_someone(email.sender):
            return email_address(email.sender)
    return None

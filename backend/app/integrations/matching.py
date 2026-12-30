"""Match an incoming email to the application it is about.

Provider-neutral: works on a sender header and a subject, so forwarded emails (v1,
`POST /emails/inbound`) and the Gmail API (v2) share the same rules.

The guiding idea: a wrong match is worse than no match. No match costs one click in the
review queue; a wrong match could move the wrong application to REJECTED. So the rules go
from most reliable to least reliable, and anything unclear returns None.

Rules, in order:
    1. Sender domain. The sender's domain, or one of its parent domains
       (`mail.stripe.com` -> `stripe.com`), equals `companies.domain`. Skipped for ATS and
       job-board senders (`greenhouse.io`, `lever.co`, ...), whose domain is not the company's.
       When the sender is an ATS, the Reply-To domain is tried the same way: ATS emails are
       sent from no-reply@greenhouse.io but often reply to the recruiter at the company.
    2. Company name. The company's name appears as a whole word in the subject or in the
       sender's display name ("Stripe via Greenhouse <no-reply@greenhouse.io>"). The body is
       not searched: it is full of other names (signatures, "companies like X", newsletters).
       For ATS senders, the address itself often names the employer: Workday sends from
       `salesforce@myworkday.com`, and career sites live on `salesforce.wd12.myworkdayjobs.com`.
       So the sender's local part is compared with company names too (letters and digits
       only, case-insensitive), skipping generic ones like `no-reply` (GENERIC_LOCAL_PARTS).
    3. Application. Among that company's OPEN applications (see OPEN_STATUSES):
       - exactly one: that one;
       - several: the one whose position appears in the subject, if exactly one does;
       - otherwise None, and the email waits in the review queue.
       If the company has no open application at all, the same rule runs on its CLOSED ones
       (rejected, withdrawn, accepted), but only for an email received before that
       application's last status change. That links history (a confirmation from months
       ago for an application rejected since) without swallowing a newer email about a
       re-application you haven't added yet. It is safe because the status rules
       refuse moving a closed application backwards, and review_queue.is_settled keeps such
       old emails out of the inbox.
"""

import re
from collections.abc import Sequence
from datetime import datetime
from email.utils import parseaddr

from publicsuffixlist import PublicSuffixList
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.integrations.email_parsing import email_address
from app.models import Application, ApplicationStatus, Company, Email

# Senders whose domain belongs to a hiring tool or job board, not to the employer.
# For these, the company has to come from the subject or the display name.
ATS_DOMAINS: frozenset[str] = frozenset(
    {
        # Applicant tracking systems
        "greenhouse.io",
        "greenhouse-mail.io",
        "lever.co",
        "ashbyhq.com",
        "myworkday.com",
        "workday.com",
        "smartrecruiters.com",
        "icims.com",
        "jobvite.com",
        "workable.com",
        "workablemail.com",
        "bamboohr.com",
        "recruitee.com",
        "teamtailor.com",
        "personio.de",
        "taleo.net",
        "successfactors.com",
        "breezy.hr",
        "applytojob.com",
        # Job boards that send "your application was sent to X"
        "linkedin.com",
        "indeed.com",
        "glassdoor.com",
        "wellfound.com",
    }
)

# Sites that run tests for companies, and write to the candidate themselves.
ASSESSMENT_SITES = frozenset(
    {
        "hackerrank.com",
        "hackerrankforwork.com",
        "codesignal.com",
        "codility.com",
        "coderbyte.com",
        "coderpad.io",
        "testgorilla.com",
        "hirevue.com",
        "qualified.io",
        "karat.com",
    }
)

# Anyone can have an address here, so the domain says nothing about who wrote.
FREE_MAIL: frozenset[str] = frozenset(
    {
        "gmail.com",
        "googlemail.com",
        "outlook.com",
        "hotmail.com",
        "live.com",
        "yahoo.com",
        "icloud.com",
        "proton.me",
        "protonmail.com",
        "gmx.com",
        "gmx.de",
        "aol.com",
    }
)

# Senders whose emails are never about an application you sent: job recommendations,
# newsletters, connection requests. They are dropped at intake (not stored, never sent to
# the AI, never in the review queue). Exact addresses, lowercase. LinkedIn's
# jobs-noreply@ ("your application was sent to X") is deliberately not here.
IGNORED_SENDERS: frozenset[str] = frozenset(
    {
        "jobalerts-noreply@linkedin.com",
        "newsletters-noreply@linkedin.com",
        "invitations@linkedin.com",
        "notifications-noreply@linkedin.com",
        "noreply@glassdoor.com",
        "alert@indeed.com",
        "jobalerts@indeed.com",
        "noreply@jobright.ai",
    }
)


def is_ignored_sender(sender: str) -> bool:
    """True for a job-alert or newsletter sender in IGNORED_SENDERS."""
    return email_address(sender) in IGNORED_SENDERS


# Statuses where an email can still be about this application.
# GHOSTED is included on purpose: a ghosted application coming back is exactly what we want
# to catch. ACCEPTED and WITHDRAWN are finished. REJECTED is left out too: a late reply after
# a rejection is rare, and keeping it would make a re-application at the same company
# ambiguous (two "open" applications) for every email that follows.
OPEN_STATUSES: frozenset[ApplicationStatus] = frozenset(
    {
        ApplicationStatus.APPLIED,
        ApplicationStatus.OA,
        ApplicationStatus.INTERVIEWING,
        ApplicationStatus.OFFER,
        ApplicationStatus.GHOSTED,
    }
)


# ATS local parts that name a mailbox, not an employer.
GENERIC_LOCAL_PARTS: frozenset[str] = frozenset(
    {
        "noreply",
        "donotreply",
        "notifications",
        "notification",
        "jobs",
        "careers",
        "career",
        "talent",
        "recruiting",
        "recruitment",
        "hiring",
        "hello",
        "team",
        "info",
        "mail",
        "support",
        "reply",
        "candidates",
        "apply",
        "us",
        "eu",
    }
)


def _squash(text: str) -> str:
    """Lowercase letters and digits only: 'Coca-Cola' and 'coca-cola' both become 'cocacola'."""
    return "".join(ch for ch in text.lower() if ch.isalnum())


def sender_domain(sender: str) -> str | None:
    """Lowercase domain of a From header like 'Stripe <jobs@stripe.com>', or None if malformed."""
    address = email_address(sender)
    if "@" not in address:
        return None
    domain = address.rsplit("@", 1)[1].strip().rstrip(".").lower()
    # Needs at least "name.tld"; rejects "a@b", "a@.com" and the like.
    labels = domain.split(".")
    if len(labels) < 2 or not all(labels):
        return None
    return domain


_SUFFIXES = PublicSuffixList()

# The first half of endings like co.uk and com.mx.
_ENDINGS = frozenset({"ac", "co", "com", "edu", "gob", "gov", "net", "org"})


def candidate_domains(domain: str) -> list[str]:
    """The domain and its parents with at least two labels, most specific first.

    `mail.careers.stripe.com` -> [mail.careers.stripe.com, careers.stripe.com, stripe.com]
    """
    labels = domain.lower().split(".")
    return [".".join(labels[i:]) for i in range(len(labels) - 1)]


def is_shared_ending(domain: str) -> bool:
    """True for endings like co.uk and com.mx, which are not anyone's site."""
    return domain.count(".") == 1 and domain.partition(".")[0] in _ENDINGS


def own_domain(domain: str) -> str | None:
    """The part somebody registered: stripe.com for mail.stripe.com, stripe.co.uk for itself.

    Its owner chooses everything in front of it, so a company's name there proves nothing.
    Hosts that give each customer a name count as endings too: alice.github.io and bob.github.io
    are two owners. The list of endings is Mozilla's Public Suffix List, shipped in the package.
    """
    owned: str | None = _SUFFIXES.privatesuffix(domain.lower())
    return owned


def is_ats(domain: str) -> bool:
    """True if the domain (or a parent, e.g. `hire.lever.co`) is an ATS or job-board sender."""
    return any(candidate in ATS_DOMAINS for candidate in candidate_domains(domain))


def _normalize_company_domain(domain: str) -> str:
    """Stored domains may be 'www.Stripe.com' or 'stripe.com.'; compare on 'stripe.com'."""
    domain = domain.strip().rstrip(".").lower()
    return domain.removeprefix("www.")


def _contains_word(text: str, phrase: str) -> bool:
    """Whole-word, case-insensitive search, so 'Box' does not match 'Inbox digest'.

    Lookarounds instead of \\b, because names can start or end with a non-word character
    ("C++", "Klarna.").
    """
    pattern = rf"(?<!\w){re.escape(phrase.strip())}(?!\w)"
    return re.search(pattern, text, flags=re.IGNORECASE) is not None


def _company_by_domain(db: Session, user_id: int, domain: str) -> Company | None:
    """Rule 1: the company whose domain is the most specific match for the sender's domain."""
    candidates = candidate_domains(domain)
    # Also accept a stored "www." prefix or trailing dot; Python normalises the rest below.
    lookup = candidates + [f"www.{c}" for c in candidates] + [f"{c}." for c in candidates]
    companies = db.scalars(
        select(Company).where(
            Company.user_id == user_id, func.lower(func.trim(Company.domain)).in_(lookup)
        )
    ).all()
    if not companies:
        return None

    def specificity(company: Company) -> int:
        # Lower index in `candidates` = more specific domain.
        return candidates.index(_normalize_company_domain(company.domain or ""))

    best = min(specificity(company) for company in companies)
    winners = [company for company in companies if specificity(company) == best]
    # Two companies sharing a domain is a data problem; don't pick one at random.
    return winners[0] if len(winners) == 1 else None


def _company_by_name(db: Session, user_id: int, text: str) -> Company | None:
    """Rule 2: the single company whose name appears in `text` as a whole word.

    Fine to load every company: one user has a few hundred rows at most.
    When several names match, a name contained in a longer matching name is dropped
    ("Meta" inside "Meta Reality Labs"). If more than one remains, give up.
    """
    hits = [
        company
        for company in db.scalars(select(Company).where(Company.user_id == user_id)).all()
        if company.name.strip() and _contains_word(text, company.name)
    ]
    longest = [
        hit
        for hit in hits
        if not any(
            other is not hit
            and len(other.name) > len(hit.name)
            and _contains_word(other.name, hit.name)
            for other in hits
        )
    ]
    return longest[0] if len(longest) == 1 else None


def _company_by_local_part(db: Session, user_id: int, sender: str) -> Company | None:
    """Rule 2 for ATS senders: `salesforce@myworkday.com` names Salesforce."""
    address = email_address(sender)
    local = _squash(address.split("@", 1)[0]) if "@" in address else ""
    if len(local) < 2 or local in GENERIC_LOCAL_PARTS:
        return None
    companies = db.scalars(select(Company).where(Company.user_id == user_id)).all()
    hits = [c for c in companies if _squash(c.name) == local]
    return hits[0] if len(hits) == 1 else None


def _pick(applications: Sequence[Application], subject: str) -> Application | None:
    """The only application, or the one whose position is named in the subject."""
    if len(applications) == 1:
        return applications[0]
    named = [app for app in applications if _contains_word(subject, app.position)]
    return named[0] if len(named) == 1 else None


def _closed_before(application: Application, received_at: datetime) -> bool:
    """True if the email predates the application's last status change: it is history."""
    changes = application.standing_events
    return bool(changes) and received_at < max(event.occurred_at for event in changes)


def _application_for_company(
    db: Session, company: Company, subject: str, received_at: datetime | None = None
) -> Application | None:
    """Rule 3: the company's one open application, or the one named in the subject.

    With no open application, the same choice among its closed ones, but only for an email
    that predates the closing (history). A newer email is about something new, maybe a
    re-application you haven't added yet, so it stays unmatched for the review queue.
    """
    applications = db.scalars(
        select(Application)
        .where(Application.company_id == company.id)
        .order_by(Application.applied_at.desc(), Application.id.desc())
    ).all()
    open_ones = [app for app in applications if app.status in OPEN_STATUSES]
    if open_ones:
        return _pick(open_ones, subject)
    if received_at is None:
        return None
    return _pick([app for app in applications if _closed_before(app, received_at)], subject)


def match_application(
    db: Session,
    user_id: int,
    sender: str,
    subject: str,
    reply_to: str | None = None,
    received_at: datetime | None = None,
) -> Application | None:
    """Find the application an email is about (see the module docstring), or None.

    Only `user_id`'s companies and applications are searched (6.8d): an email in one
    user's inbox can never be linked to another user's application.
    """
    company = None
    for header in (sender, reply_to):
        domain = sender_domain(header) if header else None
        if domain is not None and not is_ats(domain):
            company = _company_by_domain(db, user_id, domain)
            if company is not None:
                break

    if company is None:
        display_name, _ = parseaddr(sender)
        company = _company_by_name(db, user_id, f"{subject}\n{display_name}")

    own_domain = sender_domain(sender)  # `domain` above may be the Reply-To's by now
    if company is None and own_domain is not None and is_ats(own_domain):
        company = _company_by_local_part(db, user_id, sender)

    if company is None:
        return None
    return _application_for_company(db, company, subject, received_at)


def match_email(db: Session, email: Email) -> Application | None:
    """Match a stored Email row (for the intake -> match -> classify chain in 5.2)."""
    return match_application(
        db,
        email.user_id,
        email.sender,
        email.subject,
        email.reply_to,
        received_at=email.received_at,
    )

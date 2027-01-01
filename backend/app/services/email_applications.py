"""Turn an "application received" email into an application, without typing anything.

The sync calls find_or_add for each email it has classified. A confirmation the AI is sure
about, that names the company and the role, becomes an application in APPLIED, dated when the
email arrived. The Inbox's "Add application" button uses add_application too, with whatever
the user corrected.

Only CONFIRMATION adds one by itself. An unmatched interview or test invite may come from a
recruiter the user never applied to, and its date is not the day they applied, so the Inbox
asks (with the details filled in).

Rules that keep wrong applications out:
    - The company and the role must appear in the email itself (appears). The AI can make a
      name up; the email's text can't.
    - An open application for the same role at that company is linked, never repeated. Two
      confirmations from one sender with different titles are two applications, however alike.
    - An open application for another role at that company is a second application if the first
      came from email too: both titles are the company's own. If the user typed the first one,
      ask: it may be the same job under their own title.
    - Only closed applications there: this is a new one (they applied again).
    - A job number in the email ("ID: 10000001") goes before all of these: the same number is
      the same application, another number is another one (services.job_numbers).

An email with news (a test, an interview, a rejection, an offer) goes through
application_for_news: what the AI read in it can find the application when the sender and the
subject don't, and stops a rejection for one role from closing the application for another.
Its status only changes by itself if known_sender() recognises who wrote: anyone can write
"you are rejected by Stripe", or hide instructions for the AI in an email.
"""

import re
from datetime import date, timedelta
from urllib.parse import urlsplit

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations.classifier import ClassificationResult, status_for_classification
from app.integrations.email_parsing import email_address
from app.integrations.job_postings import UnsupportedLinkError, parse_link
from app.integrations.matching import (
    ASSESSMENT_SITES,
    FREE_MAIL,
    OPEN_STATUSES,
    candidate_domains,
    is_ats,
    own_domain,
    sender_domain,
)
from app.models import (
    Application,
    ApplicationSource,
    ApplicationStatus,
    CalendarEvent,
    CalendarEventKind,
    CalendarEventState,
    Company,
    Email,
    EmailClassification,
    EventSource,
    NextAction,
    StatusEvent,
)
from app.services.email_intake import make_snippet
from app.services.job_numbers import is_another_job
from app.services.resumes import default_resume_id
from app.services.status_rules import default_next_action, set_done, set_finished
from app.services.user_settings import user_zone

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
# A job's page anywhere else is recognised by its address: a word like these, and an id.
_JOB_WORDS = frozenset(
    [
        "job",
        "jobs",
        "career",
        "careers",
        "position",
        "positions",
        "opening",
        "openings",
        "vacancy",
        "vacancies",
        "posting",
        "postings",
        "requisition",
        "requisitions",
    ]
)
_JOB_ID = re.compile(r"[0-9]{5,}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", re.IGNORECASE)
_LINKEDIN_JOBS = "https://www.linkedin.com/jobs/view/"
_LINKEDIN_JOB = re.compile(r"(?:/comm)?/jobs/view/(?:[^/]*-)?([0-9]+)/?$")
JOB_BOARDS = frozenset({"indeed.com", "glassdoor.com", "wellfound.com"})
# Endings that differ between how people and emails write one company's name.
_LEGAL_ENDINGS = ("inc", "llc", "ltd", "gmbh", "ag", "corp", "corporation")


def _words(text: str) -> list[str]:
    """Lowercase words, punctuation dropped: "Engineer, Backend (m/f)" -> engineer backend m f."""
    return "".join(ch if ch.isalnum() else " " for ch in text.casefold()).split()


def appears(phrase: str, text: str) -> bool:
    """True if the phrase's words stand together in the text, whatever the punctuation."""
    words = _words(phrase)
    return bool(words) and f" {' '.join(words)} " in f" {' '.join(_words(text))} "


def _company_key(name: str) -> str:
    words = _words(name)
    if len(words) > 1 and words[-1] in _LEGAL_ENDINGS:
        words.pop()
    return "".join(words)


# Ways to write one role that people and companies mix.
_ROLE_PHRASES = (
    ("back end", "backend"),
    ("front end", "frontend"),
    ("full stack", "fullstack"),
    ("swe", "software engineer"),
    ("sde", "software development engineer"),
)
_ROLE_WORDS = {
    "engineering": "engineer",
    "development": "developer",
    "dev": "developer",
    "internship": "intern",
    "sr": "senior",
    "jr": "junior",
}


def _role_words(role: str) -> set[str]:
    text = f" {' '.join(_words(role))} "
    for written, meant in _ROLE_PHRASES:
        text = text.replace(f" {written} ", f" {meant} ")
    return {_ROLE_WORDS.get(word, word) for word in text.split()}


def same_role(a: str, b: str) -> bool:
    """ "Backend Engineer" and "Engineer, Back-end (Python)" are one role: one has all the
    words of the other."""
    first, second = _role_words(a), _role_words(b)
    return bool(first and second) and (first <= second or second <= first)


def _starts_with(longer: str, shorter: str) -> bool:
    words, start = _words(longer), _words(shorter)
    return words[: len(start)] == start


def find_company(db: Session, user_id: int, name: str) -> Company | None:
    """The user's company with this name, ignoring case, punctuation and "Inc."."""
    key = _company_key(name)
    companies = db.scalars(select(Company).where(Company.user_id == user_id).order_by(Company.id))
    return next((company for company in companies if _company_key(company.name) == key), None)


def _open_applications(db: Session, company: Company, email: Email) -> list[Application]:
    """The open applications there that this email can be about: not another job's."""
    open_ones = db.scalars(
        select(Application).where(
            Application.company_id == company.id, Application.status.in_(OPEN_STATUSES)
        )
    )
    return [application for application in open_ones if not is_another_job(email, application)]


def _company_domain(name: str, sender: str) -> str | None:
    """The sender's domain if it carries the company's name (stripe.com for Stripe).

    Later emails are matched on it, so a wrong one would send them to the wrong application.
    A hiring tool's domain, or a person's own gmail.com, never qualifies. Nor does the name in
    front of somebody else's domain (stripe.attacker.com).
    """
    domain = sender_domain(sender)
    if domain is None or is_ats(domain):
        return None
    owned = own_domain(domain)
    if owned is None or _company_key(owned.split(".")[0]) != _company_key(name):
        return None
    return owned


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


def tidy_link(url: str) -> str:
    """A LinkedIn job link without its tracking codes, which are tied to the user's account."""
    parts = urlsplit(url)
    job = _LINKEDIN_JOB.match(parts.path)
    if job and "linkedin.com" in candidate_domains(parts.hostname or ""):
        return f"{_LINKEDIN_JOBS}{job[1]}/"
    return url


def on_posting_site(url: str) -> bool:
    """A job on a site where every link of this shape is one: /<company>/<job>."""
    parts = urlsplit(url)
    path = parts.path.strip("/").split("/")
    # The company's own page there is not a posting, nor are the pages about your application:
    # smartrecruiters.com/my-applications/..., lever.co/<company>/m/...
    return (
        parts.hostname in POSTING_HOSTS
        and len(path) >= 2
        and path[0] != "my-applications"
        and path[1] != "m"
    )


def _carries_job_id(url: str) -> bool:
    """A company's own page that shows a job from a site we can read: ?gh_jid=123."""
    try:
        parse_link(url)
    except UnsupportedLinkError:
        return False
    return True


def looks_like_posting(url: str) -> bool:
    """A job's page on any other site: the address talks about jobs and carries a job's id."""
    parts = urlsplit(url)
    host = parts.hostname or ""
    if "linkedin.com" in candidate_domains(host):
        return _LINKEDIN_JOB.match(parts.path) is not None
    words = {host.split(".")[0], *parts.path.lower().split("/")}
    return bool(words & _JOB_WORDS) and _JOB_ID.search(parts.path) is not None


def posting_link(links: list[str]) -> str | None:
    """The posting to keep on a new application. An unknown site is only shown as a link."""
    posting = next((link for link in links if on_posting_site(link)), None) or next(
        (link for link in links if _carries_job_id(link)), None
    )
    if posting is None:
        tidied = map(tidy_link, links)
        posting = next((link for link in tidied if link.startswith(_LINKEDIN_JOBS)), None)
    return posting if posting and len(posting) <= 1000 else None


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
        job_url=posting_link(email.links),
        source=_source(email.sender),
        status=ApplicationStatus.APPLIED,
        next_action=default_next_action(ApplicationStatus.APPLIED),
        applied_at=applied_at or email.received_at.astimezone(user_zone(db, email.user_id)).date(),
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


def email_text(email: Email) -> str:
    return f"{email.sender}\n{email.subject}\n{email.body_text or email.snippet or ''}"


def _came_from_email(application: Application) -> bool:
    return any(
        event.from_status is None and event.source == EventSource.EMAIL
        for event in application.status_events
    )


def _other_title_from_same_sender(
    email: Email, position: str, application: Application
) -> str | None:
    """The title in the confirmation that added this application, if `email` is another
    confirmation from the same sender with a different one. None if there is no such thing.

    One sender writes one job's title one way, so two titles are two jobs, even when one has all
    the words of the other: "AI Software Engineer" and "Software Engineer, Enterprise AI Platform".
    A job board and the company do write one job differently, so there same_role decides.
    """
    added_by = {event.email_id for event in application.status_events if event.from_status is None}
    for first in application.emails:
        if (
            first.id in added_by
            and first.id != email.id
            and first.position_guess
            and email_address(first.sender) == email_address(email.sender)
            and _role_words(first.position_guess) != _role_words(position)
        ):
            return first.position_guess
    return None


# A company saying no, or inviting you, in the languages the job emails come in.
_NEWS_WORDS = re.compile(
    r"\bnot (?:to )?(?:be )?(?:mov(?:e|ing)|proceed(?:ing)?|progress(?:ing)?|advanc(?:e|ing))\b"
    r"|\b(?:with|pursue|pursuing) other (?:candidates|applicants)\b"
    r"|\b(?:not|n't) been (?:selected|successful)\b"
    r"|\bno longer (?:being )?(?:considered|under consideration)\b"
    r"|\bposition has (?:already )?been filled\b"
    r"|\botros candidatos\b|\bno (?:has|hemos) sido seleccionad"
    r"|\bno (?:continuar|avanzar|seguir)(?:emos)? con tu\b"
    r"|\bautres candidat|\bne pas (?:donner suite|retenir)\b"
    r"|\bandere(?:n)? (?:bewerber|kandidat)|\bleider (?:eine absage|nicht)\b"
    r"|\binvit(?:e|ing) you (?:to|for)\b.{0,60}\b(?:interview|call|assessment|test|challenge)\b"
    r"|\b(?:complete|take|finish) (?:this|the|your|our|an?)\b.{0,40}"
    r"\b(?:assessment|coding (?:test|challenge)|take-home)\b"
    r"|\b(?:pick|choose|select|book) a (?:time|slot)\b"
    r"|\b(?:pleased|happy|thrilled|delighted) to offer you\b"
    r"|\binvita(?:mos|rte)\b.{0,60}\b(?:entrevista|prueba|llamada)\b",
    re.IGNORECASE,
)
_CONDITION = re.compile(r"\b(?:if|should you|whether|si|wenn|falls)\b", re.IGNORECASE)


def news_not_read(email: Email, read: str) -> bool:
    """True if the email says no, or invites you, and goes on after `read`, what the AI got.

    These often open like a confirmation ("Thank you for applying to ...") and get to the point a
    few paragraphs down. When the AI only gets the start (settings.ai_reads_full_email is off),
    this looks at the rest here, on our own server. "If you are not selected ..." is a
    condition many confirmations carry, not news.
    """
    body = " ".join((email.body_text or "").split())
    if len(make_snippet(body, len(body)) or "") <= len(read):
        return False
    return any(
        _NEWS_WORDS.search(sentence) and not _CONDITION.search(sentence)
        for sentence in re.split(r"[.!?]\s", body.replace("\u2019", "'"))
    )


# "Your application is almost complete", in the languages the job emails come in. The gap allows
# a job title in the middle ("complete your Data Engineer application"), but not another task.
_YOUR_APPLICATION = (
    r"(?:your|the)\b(?:(?!\b(?:assessment|test|challenge|interview|profile|survey)\b)[^.!?:]){0,100}?"
    r"\bapplication\b(?! (?:review|process|status|materials))"
)
_UNFINISHED_WORDS = re.compile(
    rf"\b(?:complete|finish|finali[sz]e|resume|continue) {_YOUR_APPLICATION}"
    rf"|(?:\bnot|n't) (?:yet )?(?:complete|finish|submit|sen[dt])(?:e?d|ted)? {_YOUR_APPLICATION}"
    r"|\bapplication\b[^.!?]{0,100}\bis (?:still )?(?:almost (?:complete|done|finished)"
    r"|incomplete|unfinished|not (?:yet )?(?:complete|finished|submitted))\b"
    r"|\b(?:completa|termina|finaliza) (?:tu|su) (?:solicitud|candidatura|postulaci[oó]n)\b"
    r"|\b(?:solicitud|candidatura|postulaci[oó]n) est[aá] (?:casi completa|incompleta)\b"
    r"|\b(?:compl[eé]te[rz]|terminez|finalise[rz]) votre candidature\b"
    r"|\bcandidature est (?:presque compl[eè]te|incompl[eè]te)\b"
    r"|\bschlie(?:ß|ss)en sie ihre bewerbung\b"
    r"|\bbewerbung ist (?:noch )?(?:un|nicht )vollständig\b",
    re.IGNORECASE,
)
# "Complete your candidate profile". Job sites ask for that too ("... to hear about more jobs"),
# so the sentence must also say that an application depends on it.
_PROFILE_WORDS = re.compile(
    r"\b(?:complete|finish|finali[sz]e) (?:your|the) (?:\w+ ){0,2}profile\b"
    r"|\b(?:completa|termina|finaliza) (?:tu|su) perfil\b",
    re.IGNORECASE,
)
_FOR_THE_APPLICATION = re.compile(
    r"\b(?:application|candidate profile|considered|move forward|proceed|next (?:step|stage)"
    r"|solicitud|candidatura|postulaci[oó]n)\b",
    re.IGNORECASE,
)
# A receipt this soon after "please finish" is about the form just sent, not about the rest.
_SAME_MOMENT = timedelta(hours=1)
# "Thank you for taking the time to complete your application", "once you complete ...".
_NOT_A_REQUEST = re.compile(
    r"\b(?:if|once|when|after|thank(?:s| you)|gracias|merci|danke|si|wenn)\b", re.IGNORECASE
)


def is_unfinished(email: Email) -> bool:
    """True if the email says the application was started but not sent yet, or that it needs
    the candidate's profile completed first.

    These open like a confirmation ("Thank you for your interest in ..."), and an application
    marked as sent that the company never got is a job lost. So this reads the whole email here,
    whatever the AI made of it. A wrong yes only means the Inbox asks.
    """
    text = f"{email.subject}\n\n{email.body_text or email.snippet or ''}".replace("\u2019", "'")
    return any(
        (
            _UNFINISHED_WORDS.search(sentence)
            or (_PROFILE_WORDS.search(sentence) and _FOR_THE_APPLICATION.search(sentence))
        )
        and not _NOT_A_REQUEST.search(sentence)
        for sentence in map(" ".join, map(str.split, re.split(r"[.!?]\s|\n\s*\n", text)))
    )


def note_finishing(email: Email, application: Application, *, received: bool) -> None:
    """Keep "this still needs finishing" on the application, where it outlives the Inbox.

    `received`: the email is a sure confirmation. One that came well after the last request
    means the user finished. One minutes later doesn't: hiring tools send the receipt for the
    form next to the request for the rest. When in doubt the step stays, because a leftover step
    costs a click and a missing one costs the job.

    The caller checks the sender (known_sender).
    """
    if is_unfinished(email):
        set_finished(application, False)
    elif received:
        asked = [e.received_at for e in application.emails if e is not email and is_unfinished(e)]
        if asked and email.received_at - max(asked) > _SAME_MOMENT:
            set_finished(application, True)


_STEP = (
    r"(?:interviews?|assessments?|(?:coding |technical |online |skills? )?(?:test|challenge)"
    r"|take-?home|entrevista|evaluaci[oó]n|prueba(?: t[eé]cnica)?)"
)
_THE_STEP = rf"(?:your|the|our|this|an?|tu|su|la|el) (?:[\w-]+ ){{0,3}}?{_STEP}\b"
_DONE_WORDS = re.compile(
    rf"\b(?:thanks|thank you) for (?:completing|finishing|submitting|taking) {_THE_STEP}"
    r"|\b(?:thanks|thank you) for (?:taking )?(?:the|your) time to (?:interview|speak|talk|meet)\b"
    rf"|\byou(?:'ve| have)? (?:now )?(?:successfully )?(?:completed|finished|submitted) {_THE_STEP}"
    rf"|\b(?:we(?:'ve| have)?) (?:successfully )?received {_THE_STEP}"
    rf"|\b{_STEP} (?:(?:has been|have been|was|is) )?(?:now )?(?:successfully )?"
    r"(?:completed?|submitted|received)\b"
    rf"|\bgracias por (?:completar|realizar|terminar|hacer) {_THE_STEP}"
    rf"|\bhemos recibido {_THE_STEP}",
    re.IGNORECASE,
)
# "Once you have completed ...", "you have not completed ...".
_NOT_DONE_YET = re.compile(
    r"\b(?:if|once|when|after|until|unless|before|not|never|will be|must|please"
    r"|si|cuando|despu[eé]s|una vez|no)\b|n't\b",
    re.IGNORECASE,
)
# Something else to do in the same email: then it is still the user's turn. Three things said in
# this order: "please ... schedule ... interview".
_MORE_TO_DO = tuple(
    re.compile(rf"\b(?:{words})\b", re.IGNORECASE)
    for words in (
        "please|next|now|still|need to|have to|must|invite you to|por favor|debes",
        "complete|finish|take|start|schedule|book|submit|completa|agenda|realiza",
        rf"{_STEP}|call|llamada",
    )
)


def _asks_for_more(sentence: str) -> bool:
    """True if one part of the sentence, between ". ! ?", has all of _MORE_TO_DO in order.

    Three searches, each from where the last one ended, read the text once. As a single regex
    it tried every combination of the three.
    """
    for part in re.split(r"[.!?]", sentence):
        position = 0
        for words in _MORE_TO_DO:
            found = words.search(part, position)
            if found is None:
                break
            position = found.end()
        else:
            return True
    return False


def is_step_done(email: Email) -> bool:
    """True if the email says the user did the test or interview, and asks for nothing more.

    A missed one costs a click. A wrong yes hides a deadline, so any doubt is a no.
    """
    text = f"{email.subject}\n\n{email.body_text or email.snippet or ''}".replace("\u2019", "'")
    sentences = [" ".join(part.split()) for part in re.split(r"[.!?]\s|\n\s*\n", text)]
    return any(
        _DONE_WORDS.search(sentence) and not _NOT_DONE_YET.search(sentence)
        for sentence in sentences
    ) and not any(map(_asks_for_more, sentences))


def note_done(db: Session, email: Email, application: Application) -> None:
    """Take the test or interview off the user's list if this email says it is done.

    Not when the email is older than the last invitation (it is about an earlier round), nor
    while another interview is still to come. The caller checks the sender (known_sender).
    """
    asked = application.last_activity_at
    if not is_step_done(email) or (asked is not None and email.received_at < asked):
        return
    coming = db.scalar(
        select(CalendarEvent.id)
        .join(Email, Email.id == CalendarEvent.email_id)
        .where(
            Email.application_id == application.id,
            CalendarEvent.kind == CalendarEventKind.INTERVIEW,
            CalendarEvent.state == CalendarEventState.ON_CALENDAR,
            CalendarEvent.starts_at > email.received_at,
        )
        .limit(1)
    )
    if coming is None:
        set_done(application)


def application_by_done_step(db: Session, email: Email) -> Application | None:
    """The one application waiting on a test or interview from the site that sent this email.

    Interview sites often say "thanks for completing your interview" without naming the
    company. Hiring tools and test sites that write for many companies don't count, nor does
    free mail: there the sender says nothing about which company it is.
    """
    domain = sender_domain(email.sender)
    if (
        domain is None
        or domain in FREE_MAIL
        or is_ats(domain)
        or set(candidate_domains(domain)) & ASSESSMENT_SITES
        or not is_step_done(email)
    ):
        return None
    waiting = db.scalars(
        select(Application).where(
            Application.user_id == email.user_id,
            Application.status.in_(OPEN_STATUSES),
            Application.next_action.in_((NextAction.PREPARE_OA, NextAction.PREPARE_INTERVIEW)),
        )
    )
    fitting = [
        application
        for application in waiting
        if any(sender_domain(other.sender) == domain for other in application.emails)
    ]
    return fitting[0] if len(fitting) == 1 else None


def application_for_news(
    db: Session,
    email: Email,
    matched: Application | None,
    result: ClassificationResult,
    threshold: float,
) -> Application | None:
    """Which application a sure test, interview, rejection or offer is about. None = ask.

    `matched` comes from the sender and the subject. The AI also read the company and the role,
    and both count only if the email really says them.
    """
    if (
        status_for_classification(result.classification) is None
        or result.confidence < threshold
        or email.application_id is not None  # linked before: never move it
        or (matched is not None and matched.status not in OPEN_STATUSES)  # old mail: history
    ):
        return matched
    text = email_text(email)
    position = result.position_guess
    if position and not appears(position, text):
        position = None

    if matched is not None:
        if position is None or same_role(matched.position, position):
            return matched
        company: Company | None = matched.company
    elif result.company_guess and appears(result.company_guess, text):
        company = find_company(db, email.user_id, result.company_guess)
    else:
        return None
    fitting = [
        application
        for application in (_open_applications(db, company, email) if company else [])
        if position is None or same_role(application.position, position)
    ]
    return fitting[0] if len(fitting) == 1 else None


def at_saved_domain(domain: str, company: Company) -> bool:
    """True if an email domain is the one saved for the company, or part of it."""
    if not company.domain:
        return False
    known = company.domain.strip().rstrip(".").lower().removeprefix("www.")
    return known in candidate_domains(domain) or domain in candidate_domains(known)


def vouched_for(
    header: str,
    application: Application,
    *,
    besides: Email | None = None,
    confirmed_only: bool = False,
) -> bool:
    """True if the user already trusted this sender for this application.

    It wrote the email that added the application, or one they confirmed in the Inbox. `besides`
    leaves out one email, so that it can't vouch for itself. `confirmed_only` counts only the
    Inbox: the sync can add an application without the user looking at the email.
    """
    domain = sender_domain(header)
    if domain is None:
        return False

    # A free mail domain is shared by everyone, so there the whole address must be the same.
    def writer(sender: str) -> str | None:
        return email_address(sender) if domain in FREE_MAIL else sender_domain(sender)

    added_by = {event.email_id for event in application.status_events if event.from_status is None}
    return any(
        writer(other.sender) == writer(header)
        for other in application.emails
        if other is not besides
        and (other.reviewed_at is not None or (not confirmed_only and other.id in added_by))
    )


def known_sender(email: Email, application: Application) -> bool:
    """True if the sender is one that would write about this application.

    Either a hiring tool or test site, or the company's own domain. A company with no saved
    domain is recognised by its name (nimbus.io or nimbuslabs.com for Nimbus Labs). Otherwise,
    a sender the user already vouched for. Reply-To doesn't count: the sender can write anything
    there.
    """
    domain = sender_domain(email.sender)
    if domain is None:
        return False
    if is_ats(domain) or set(candidate_domains(domain)) & ASSESSMENT_SITES:
        return True

    company = application.company
    if at_saved_domain(domain, company):
        return True
    if not company.domain:
        words = _words(company.name)
        names = {"".join(words[: end + 1]) for end in range(len(words))}
        if any(d.split(".")[0].replace("-", "") in names for d in candidate_domains(domain)):
            return True
    return vouched_for(email.sender, application, besides=email)


def find_or_add(
    db: Session,
    email: Email,
    matched: Application | None,
    result: ClassificationResult,
    threshold: float,
) -> tuple[Application | None, bool]:
    """The application a classified email belongs to, and whether it was just created.

    `matched` is what the sender and subject alone found (integrations.matching). Only a sure
    confirmation naming a company and a role can add one; see application_for_news for the rest.
    """
    if result.classification != EmailClassification.CONFIRMATION:
        return application_for_news(db, email, matched, result, threshold), False
    company_name, position = result.company_guess, result.position_guess
    if (
        result.confidence < threshold
        or not company_name
        or not position
        or email.application_id is not None  # linked before: never move it
        or (matched is not None and matched.status not in OPEN_STATUSES)  # old mail: history
    ):
        return matched, False
    text = email_text(email)
    if not (appears(company_name, text) and appears(position, text)):
        return matched, False

    company = matched.company if matched else find_company(db, email.user_id, company_name)
    open_ones = _open_applications(db, company, email) if company else []
    exact = [app for app in open_ones if _role_words(app.position) == _role_words(position)]
    if len(exact) == 1:
        return exact[0], False
    same = []
    for app in open_ones:
        if not same_role(app.position, position):
            continue
        other = _other_title_from_same_sender(email, position, app)
        if other is None:
            same.append(app)
        elif _starts_with(position, other) or _starts_with(other, position):
            return None, False  # "Engineer" and "Engineer, Payments": cut short, or two? Ask.
    if len(same) == 1:
        return same[0], False
    if same or not all(_came_from_email(app) for app in open_ones):
        return None, False
    application = add_application(
        db, email, company_name=company_name, position=position, location=result.location_guess
    )
    return application, True

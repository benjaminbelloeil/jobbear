"""The number a company gives a job: "Software Engineer (ID: 10000001)".

Big companies post dozens of jobs with much alike titles, so a title can't always say which one
an email is about. The number can: the same number is the same job, another number is another job.

Only a number the email calls a job's counts. A candidate or application id is about the person,
and an email that names several jobs (a list of openings) is about none of them in particular.
"""

import re

from app.models import Application, Email

_JOB_NUMBER = re.compile(
    r"(?:(?<!\bcandidate )(?<!\bapplicant )(?<!\bapplication )\(ID"
    r"|\((?:job|req(?:uisition)?) ID"
    r"|\b(?:job|req(?:uisition)?|position|posting) (?:ID|number|no\.?))"
    r"\s?[:#]?\s?#?((?:[A-Z]{1,4}-?)?\d[\d-]{3,}\d)\b",
    re.IGNORECASE,
)


def job_number(email: Email) -> str | None:
    """The one job number in the email, or None."""
    text = " ".join(f"{email.subject}\n{email.body_text or email.snippet or ''}".split())
    found = {number.upper() for number in _JOB_NUMBER.findall(text)}
    return found.pop() if len(found) == 1 else None


def own_numbers(application: Application) -> set[str]:
    """The numbers known to be this application's: those in the email that added it. Other emails
    were linked by their title, which can be wrong."""
    added_by = {event.email_id for event in application.status_events if event.from_status is None}
    numbers = (job_number(email) for email in application.emails if email.id in added_by)
    return {number for number in numbers if number}


def _reviewed_numbers(application: Application) -> set[str]:
    """Numbers in emails the user handled. They may have linked them, or only dismissed them:
    reviewed_at doesn't say which. So these prove nothing, but they do leave doubt."""
    numbers = (job_number(email) for email in application.emails if email.reviewed_at is not None)
    return {number for number in numbers if number}


def is_another_job(email: Email, application: Application) -> bool:
    """True if both have a number and they differ. Without one on each side, nobody can say."""
    number = job_number(email)
    if number is None:
        return False
    known = own_numbers(application)
    return bool(known) and number not in known | _reviewed_numbers(application)

"""Send JobBear's emails: sign-in links, notices, renewal reminders, failed-backup alerts.

Two providers (settings.email_provider):
    - "log": write the link to the server log instead of sending anything. For local
      development and self-hosting without an email service: the owner copies the link
      from the log. Logging a sign-in link is only acceptable because, in this mode, the
      log is the delivery channel.
    - "resend": send a real email through Resend's HTTP API (https://resend.com/docs/api-reference/emails/send-email).
"""

import logging
from datetime import datetime

import httpx

from app.config import Settings
from app.integrations.renewal_email import build_renewal_reminder_email
from app.integrations.sign_in_email import (
    SignInEmail,
    build_no_account_email,
    build_sign_in_email,
)

logger = logging.getLogger(__name__)

RESEND_URL = "https://api.resend.com/emails"


class EmailNotSentError(Exception):
    """The provider refused or didn't answer. The message names the provider, not the user."""


def send_magic_link(settings: Settings, to: str, link: str) -> None:
    """Deliver the link to `to`. Raises EmailNotSentError if the provider fails."""
    if settings.email_provider == "log":
        logger.warning("Sign-in link for %s (EMAIL_PROVIDER=log): %s", to, link)
        return
    _send(settings, to, build_sign_in_email(link, settings.magic_link_minutes, settings.app_url))


def send_no_account_notice(settings: Settings, to: str, signup_url: str) -> None:
    """Tell `to` there's no account for it and where to get one. Raises EmailNotSentError.

    In "log" mode the address is left out: unlike a sign-in link, nobody needs to copy
    anything from this log line, so there's no reason to write an address to the log.
    """
    if settings.email_provider == "log":
        logger.warning("No-account notice (EMAIL_PROVIDER=log), would point to %s", signup_url)
        return
    _send(settings, to, build_no_account_email(signup_url, settings.app_url))


def send_renewal_reminder(
    settings: Settings,
    to: str,
    *,
    days: int,
    amount: int,
    currency: str,
    charge_at: datetime,
    key: str,
) -> None:
    """Tell `to` about the coming automatic charge. Raises EmailNotSentError.

    `key` names this one reminder: Resend sends only one email per key within 24 hours, so
    trying again after a lost answer can't deliver it twice.
    """
    if settings.email_provider == "log":
        logger.warning("Renewal reminder (EMAIL_PROVIDER=log) for the charge on %s", charge_at)
        return
    app_url = settings.app_url.rstrip("/")
    email = build_renewal_reminder_email(
        days=days,
        amount=amount,
        currency=currency,
        charge_at=charge_at,
        manage_url=f"{app_url}/settings?tab=billing",
        app_url=app_url,
    )
    _send(settings, to, email, key=key)


def send_backup_alert(settings: Settings, to: str, *, key: str) -> None:
    """Tell the server's owner that a backup failed. Raises EmailNotSentError."""
    if settings.email_provider == "log":
        logger.warning("Backup alert (EMAIL_PROVIDER=log): %s failed", key)
        return
    subject = "JobBear's database backup failed"
    body = (
        f"Today's backup ({key}) was not saved. JobBear tries again every hour, and this is the "
        "only email about it today. The server log says what went wrong."
    )
    email = SignInEmail(subject=subject, text=f"{body}\n", html=f"<p>{body}</p>")
    _send(settings, to, email, key=f"backup-alert-{key}")


def _send(settings: Settings, to: str, email: SignInEmail, key: str | None = None) -> None:
    if not settings.resend_api_key:
        raise EmailNotSentError("EMAIL_PROVIDER=resend but RESEND_API_KEY is not set")
    headers = {"Authorization": f"Bearer {settings.resend_api_key}"}
    if key:
        headers["Idempotency-Key"] = key
    try:
        response = httpx.post(
            RESEND_URL,
            headers=headers,
            json={
                "from": settings.email_from,
                "to": [to],
                "subject": email.subject,
                "text": email.text,
                "html": email.html,
            },
            timeout=10,
        )
        response.raise_for_status()
    except httpx.HTTPError as e:
        raise EmailNotSentError(f"Resend did not accept the email ({type(e).__name__})") from e

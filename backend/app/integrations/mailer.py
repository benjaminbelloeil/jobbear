"""Send the emails of the sign-in form: the magic link, or the "no account" notice.

Two providers (settings.email_provider):
    - "log": write the link to the server log instead of sending anything. For local
      development and self-hosting without an email service: the owner copies the link
      from the log. Logging a sign-in link is only acceptable because, in this mode, the
      log is the delivery channel.
    - "resend": send a real email through Resend's HTTP API (https://resend.com/docs/api-reference/emails/send-email).
"""

import logging

import httpx

from app.config import Settings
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


def _send(settings: Settings, to: str, email: SignInEmail) -> None:
    if not settings.resend_api_key:
        raise EmailNotSentError("EMAIL_PROVIDER=resend but RESEND_API_KEY is not set")
    try:
        response = httpx.post(
            RESEND_URL,
            headers={"Authorization": f"Bearer {settings.resend_api_key}"},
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

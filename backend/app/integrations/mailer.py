"""Send the magic sign-in email.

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

logger = logging.getLogger(__name__)

RESEND_URL = "https://api.resend.com/emails"


class EmailNotSentError(Exception):
    """The provider refused or didn't answer. The message names the provider, not the user."""


def _body(link: str, minutes: int) -> tuple[str, str]:
    text = (
        "Here is your link to sign in to JobBear:\n\n"
        f"{link}\n\n"
        f"It works once and expires in {minutes} minutes. "
        "If you didn't ask for it, ignore this email: nobody can sign in without the link."
    )
    html = (
        "<p>Here is your link to sign in to JobBear:</p>"
        f'<p><a href="{link}">Sign in to JobBear</a></p>'
        f"<p>It works once and expires in {minutes} minutes. If you didn't ask for it, "
        "ignore this email: nobody can sign in without the link.</p>"
    )
    return text, html


def send_magic_link(settings: Settings, to: str, link: str) -> None:
    """Deliver the link to `to`. Raises EmailNotSentError if the provider fails."""
    if settings.email_provider == "log":
        logger.warning("Sign-in link for %s (EMAIL_PROVIDER=log): %s", to, link)
        return

    if not settings.resend_api_key:
        raise EmailNotSentError("EMAIL_PROVIDER=resend but RESEND_API_KEY is not set")
    text, html = _body(link, settings.magic_link_minutes)
    try:
        response = httpx.post(
            RESEND_URL,
            headers={"Authorization": f"Bearer {settings.resend_api_key}"},
            json={
                "from": settings.email_from,
                "to": [to],
                "subject": "Your JobBear sign-in link",
                "text": text,
                "html": html,
            },
            timeout=10,
        )
        response.raise_for_status()
    except httpx.HTTPError as e:
        raise EmailNotSentError(f"Resend did not accept the email ({type(e).__name__})") from e

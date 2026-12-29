"""Google's side of sending email from the user's own Gmail.

The only permission asked for is gmail.send: it can send, and can't read, change or delete
anything in the mailbox. (Reading Gmail, for self-hosted copies, is integrations/gmail_client.py.)

Who may send what, and when, is services/mailbox.py.
"""

import logging
from dataclasses import dataclass
from email.message import EmailMessage
from email.policy import SMTP
from typing import Any
from urllib.parse import urlencode

import httpx

from app.config import Settings
from app.integrations.google_signin import (
    AUTHORIZE_URL,
    TOKEN_URL,
    GoogleSignInError,
    read_id_token,
)

logger = logging.getLogger(__name__)

SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send"
SCOPE = f"openid email {SEND_SCOPE}"
# The upload address takes the message as it is, up to 35 MB. The other one has a lower limit.
SEND_URL = "https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media"
REVOKE_URL = "https://oauth2.googleapis.com/revoke"
TIMEOUT_SECONDS = 10
SEND_TIMEOUT_SECONDS = 30


class MailboxError(Exception):
    """Google refused, didn't answer, or answered something we can't use. Nothing was sent."""


class AccessLostError(MailboxError):
    """The user took the permission back, or it expired. They have to connect again."""


class MissingPermissionError(MailboxError):
    """The user connected, but left the box for sending email empty."""


class MaybeSentError(Exception):
    """Google got the email, but its answer never came: it may have been sent."""


@dataclass(frozen=True)
class Connected:
    email: str
    refresh_token: str


@dataclass(frozen=True)
class Attachment:
    file_name: str
    data: bytes


def redirect_uri(settings: Settings) -> str:
    """Where Google sends people back. Must match the Google client's setting exactly."""
    return f"{settings.app_url.rstrip('/')}/auth/gmail"


def authorize_url(settings: Settings, *, state: str, nonce: str, code_challenge: str) -> str:
    return f"{AUTHORIZE_URL}?" + urlencode(
        {
            "client_id": settings.gmail_send_client_id,
            "redirect_uri": redirect_uri(settings),
            "response_type": "code",
            "scope": SCOPE,
            "state": state,
            "nonce": nonce,
            "code_challenge": code_challenge,
            "code_challenge_method": "S256",
            # A lasting key (refresh token). Google only gives one with "consent".
            "access_type": "offline",
            "prompt": "select_account consent",
        }
    )


def _token_call(settings: Settings, fields: dict[str, str], http: httpx.Client) -> dict[str, Any]:
    try:
        response = http.post(
            TOKEN_URL,
            data={
                "client_id": settings.gmail_send_client_id,
                "client_secret": settings.gmail_send_client_secret,
                **fields,
            },
            timeout=TIMEOUT_SECONDS,
        )
        answer: Any = response.json()
    except (httpx.HTTPError, ValueError) as e:
        raise MailboxError("Google did not answer.") from e
    if not isinstance(answer, dict):
        raise MailboxError("Google's answer isn't an object.")
    if response.status_code != 200:
        # Only the short name of the error: the whole answer can hold tokens.
        error = str(answer.get("error"))[:60]
        logger.warning("Gmail token refused: %s", error)
        if error == "invalid_grant":
            raise AccessLostError("Google no longer accepts this connection.")
        raise MailboxError("Google refused.")
    return answer


def connect(
    settings: Settings, *, code: str, code_verifier: str, nonce: str, client: httpx.Client
) -> Connected:
    """Swap the one-time code for the key to the mailbox, and learn whose it is."""
    answer = _token_call(
        settings,
        {
            "grant_type": "authorization_code",
            "code": code,
            "code_verifier": code_verifier,
            "redirect_uri": redirect_uri(settings),
        },
        client,
    )
    # Google lets people untick single permissions.
    if SEND_SCOPE not in str(answer.get("scope", "")).split():
        raise MissingPermissionError("Sending email wasn't allowed.")
    refresh_token = answer.get("refresh_token")
    if not isinstance(refresh_token, str) or not refresh_token:
        raise MailboxError("Google sent no refresh token.")
    try:
        who = read_id_token(settings.gmail_send_client_id, answer.get("id_token"), nonce)
    except GoogleSignInError as e:
        raise MailboxError("Google's ID token isn't valid.") from e
    return Connected(email=who.email.lower(), refresh_token=refresh_token)


def build_message(
    *, sender: str, to: str, subject: str, body: str, attachment: Attachment | None
) -> bytes:
    """The email as it travels. EmailMessage refuses a line break in a header, so an address or
    a subject can't add a hidden copy to somebody else."""
    message = EmailMessage(policy=SMTP)
    message["From"] = sender
    message["To"] = to
    message["Subject"] = subject
    message.set_content(body)
    if attachment is not None:
        message.add_attachment(
            attachment.data, maintype="application", subtype="pdf", filename=attachment.file_name
        )
    return message.as_bytes()


def send(settings: Settings, refresh_token: str, message: bytes, client: httpx.Client) -> None:
    """Send it. Returns only if Google said it was sent.

    MailboxError: surely not sent. MaybeSentError: nobody knows, so it must not be tried again.
    """
    answer = _token_call(
        settings, {"grant_type": "refresh_token", "refresh_token": refresh_token}, client
    )
    try:
        response = client.post(
            SEND_URL,
            content=message,
            headers={
                "Authorization": f"Bearer {answer.get('access_token')}",
                "Content-Type": "message/rfc822",
            },
            timeout=SEND_TIMEOUT_SECONDS,
        )
    except (httpx.ConnectError, httpx.ConnectTimeout) as e:
        raise MailboxError("Gmail could not be reached.") from e
    except httpx.HTTPError as e:
        raise MaybeSentError from e
    if response.status_code >= 500:
        raise MaybeSentError
    if response.status_code != 200:
        logger.warning("Gmail refused an email: %s", response.status_code)
        if response.status_code == 401:
            raise AccessLostError("Google no longer accepts this connection.")
        raise MailboxError("Gmail refused the email.")


def revoke(refresh_token: str, client: httpx.Client) -> None:
    """Give the permission back to Google. Best effort: our copy is deleted either way."""
    try:
        client.post(REVOKE_URL, data={"token": refresh_token}, timeout=TIMEOUT_SECONDS)
    except httpx.HTTPError:
        logger.warning("Google didn't answer when a mailbox was disconnected")

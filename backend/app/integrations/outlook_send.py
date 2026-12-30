"""Microsoft's side of sending email from the user's own Outlook (also Hotmail, Live and
Microsoft 365), with the Microsoft Graph API.

The only mailbox permission asked for is Mail.Send: it can send, and can't read, change or
delete anything.
"""

import base64
import json
import logging
from typing import Any
from urllib.parse import urlencode

import httpx
import jwt

from app.config import Settings
from app.integrations.mail_sending import (
    AccessLostError,
    Attachment,
    AttachmentTooLargeError,
    Connected,
    MailboxError,
    MaybeSentError,
    MissingPermissionError,
)

logger = logging.getLogger(__name__)

# "common": personal accounts, and work or school ones.
AUTHORIZE_URL = "https://login.microsoftonline.com/common/oauth2/v2.0/authorize"
TOKEN_URL = "https://login.microsoftonline.com/common/oauth2/v2.0/token"
SEND_URL = "https://graph.microsoft.com/v1.0/me/sendMail"
SEND_SCOPE = "https://graph.microsoft.com/Mail.Send"
# offline_access: a lasting key, so people connect once.
SCOPE = f"openid email profile offline_access {SEND_SCOPE}"
# Graph takes files under 3 MB in one call. Bigger ones need permission to edit the mailbox.
MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024 - 1
TIMEOUT_SECONDS = 10
SEND_TIMEOUT_SECONDS = 30
CLOCK_SKEW_SECONDS = 30


def redirect_uri(settings: Settings) -> str:
    """Where Microsoft sends people back. Must match the app registration exactly."""
    return f"{settings.app_url.rstrip('/')}/auth/outlook"


def authorize_url(settings: Settings, *, state: str, nonce: str, code_challenge: str) -> str:
    return f"{AUTHORIZE_URL}?" + urlencode(
        {
            "client_id": settings.outlook_send_client_id,
            "redirect_uri": redirect_uri(settings),
            "response_type": "code",
            "response_mode": "query",
            "scope": SCOPE,
            "state": state,
            "nonce": nonce,
            "code_challenge": code_challenge,
            "code_challenge_method": "S256",
            "prompt": "select_account",
        }
    )


def _token_call(settings: Settings, fields: dict[str, str], http: httpx.Client) -> dict[str, Any]:
    try:
        response = http.post(
            TOKEN_URL,
            data={
                "client_id": settings.outlook_send_client_id,
                "client_secret": settings.outlook_send_client_secret,
                **fields,
            },
            timeout=TIMEOUT_SECONDS,
        )
        answer: Any = response.json()
    except (httpx.HTTPError, ValueError) as e:
        raise MailboxError("Microsoft did not answer.") from e
    if not isinstance(answer, dict):
        raise MailboxError("Microsoft's answer isn't an object.")
    if response.status_code != 200:
        # Only the short name of the error: the description can name the person.
        error = str(answer.get("error"))[:60]
        logger.warning("Outlook token refused: %s", error)
        if error in ("invalid_grant", "interaction_required", "consent_required"):
            raise AccessLostError("Microsoft no longer accepts this connection.")
        raise MailboxError("Microsoft refused.")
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
    # Microsoft writes it with or without the address in front.
    allowed = {scope.rsplit("/", 1)[-1].lower() for scope in str(answer.get("scope", "")).split()}
    if "mail.send" not in allowed:
        raise MissingPermissionError("Sending email wasn't allowed.")
    refresh_token = answer.get("refresh_token")
    if not isinstance(refresh_token, str) or not refresh_token:
        raise MailboxError("Microsoft sent no refresh token.")
    address = _address(settings.outlook_send_client_id, answer.get("id_token"), nonce)
    return Connected(email=address, key=refresh_token)


def _address(client_id: str, id_token: Any, nonce: str) -> str:
    """The account's address, to show it. Microsoft doesn't promise that it is right, so nothing
    is decided with it: build_message leaves the sender out and Outlook fills in the real one.

    The signature isn't checked, which is only right because the token came straight from
    Microsoft over HTTPS (OpenID Connect Core, 3.1.3.7, step 6).
    """
    if not isinstance(id_token, str):
        raise MailboxError("Microsoft sent no ID token.")
    try:
        claims = jwt.decode(
            id_token,
            options={
                "verify_signature": False,
                "verify_aud": True,
                "verify_exp": True,
                "require": ["iss", "aud", "exp", "tid", "nonce"],
            },
            audience=client_id,
            leeway=CLOCK_SKEW_SECONDS,
        )
    except jwt.InvalidTokenError as e:
        raise MailboxError("Microsoft's ID token isn't valid.") from e
    # Every organization has its own issuer, named after its id (tid).
    if claims["iss"] != f"https://login.microsoftonline.com/{claims['tid']}/v2.0":
        raise MailboxError("The ID token isn't from Microsoft.")
    if claims["nonce"] != nonce:
        raise MailboxError("The ID token belongs to another connection.")
    for claim in ("email", "preferred_username"):
        address = claims.get(claim)
        if isinstance(address, str) and "@" in address and len(address) <= 320:
            return address.lower()
    raise MailboxError("The ID token has no address.")


def build_message(*, to: str, subject: str, body: str, attachment: Attachment | None) -> bytes:
    """The email as Graph wants it. Without a sender: it is always the connected account."""
    message: dict[str, Any] = {
        "subject": subject,
        "body": {"contentType": "Text", "content": body},
        "toRecipients": [{"emailAddress": {"address": to}}],
    }
    if attachment is not None:
        if len(attachment.data) > MAX_ATTACHMENT_BYTES:
            raise AttachmentTooLargeError("Outlook takes files under 3 MB.")
        message["attachments"] = [
            {
                "@odata.type": "#microsoft.graph.fileAttachment",
                "name": attachment.file_name,
                "contentType": "application/pdf",
                "contentBytes": base64.b64encode(attachment.data).decode(),
            }
        ]
    return json.dumps({"message": message}).encode()


def send(
    settings: Settings, refresh_token: str, message: bytes, client: httpx.Client
) -> str | None:
    """Send it. Returns only if Microsoft took it, with the new key that replaces the old one.

    MailboxError: surely not sent. MaybeSentError: nobody knows, so it must not be tried again.
    """
    answer = _token_call(
        settings,
        {"grant_type": "refresh_token", "refresh_token": refresh_token, "scope": SCOPE},
        client,
    )
    try:
        response = client.post(
            SEND_URL,
            content=message,
            headers={
                "Authorization": f"Bearer {answer.get('access_token')}",
                "Content-Type": "application/json",
            },
            timeout=SEND_TIMEOUT_SECONDS,
        )
    except (httpx.ConnectError, httpx.ConnectTimeout) as e:
        raise MailboxError("Outlook could not be reached.") from e
    except httpx.HTTPError as e:
        raise MaybeSentError from e
    if response.status_code >= 500:
        raise MaybeSentError
    if response.status_code != 202:
        logger.warning("Outlook refused an email: %s", response.status_code)
        if response.status_code == 401:
            raise AccessLostError("Microsoft no longer accepts this connection.")
        raise MailboxError("Outlook refused the email.")
    renewed = answer.get("refresh_token")
    return renewed if isinstance(renewed, str) and renewed else None

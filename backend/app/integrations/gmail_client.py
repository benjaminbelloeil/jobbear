"""Read-only Gmail access through the Gmail API.

Scope: https://www.googleapis.com/auth/gmail.readonly, and never more. JobBear only reads:
it never sends, labels, archives or deletes.

Who can use this without Google's paid review: the OAuth app stays in "Testing" mode in
Google Cloud, with your own address added as a test user. That is free and needs no
verification, but Google expires the login after 7 days in that mode, so the token then
stops refreshing and you sign in again (`python -m app.scripts.gmail_login`).
Publishing the app for other people is what needs the yearly CASA assessment, because
gmail.readonly is a "restricted" scope. Self-hosters each make their own Testing-mode app.

The first login opens a browser (InstalledAppFlow); the token is cached at
settings.google_token_path and refreshed from then on without a browser.

Docs: https://developers.google.com/gmail/api/quickstart/python
      https://developers.google.com/gmail/api/reference/rest/v1/users.messages
"""

import base64
import logging
import os
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from html import unescape
from pathlib import Path
from typing import Any

from google.auth.exceptions import RefreshError
from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import InstalledAppFlow
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError

from app.integrations.invites import MAX_INVITE_CHARS

logger = logging.getLogger(__name__)

GMAIL_SCOPES = ["https://www.googleapis.com/auth/gmail.readonly"]

# messages.list returns at most 500 ids per page; 100 keeps each call small.
LIST_PAGE_SIZE = 100

# Gmail limits how many "quota units" one user may spend per minute (messages.get costs 5),
# and a first sync fetching 200 full messages back to back goes over it. execute() retries
# 429 and 403 rateLimitExceeded/userRateLimitExceeded (and 5xx) with exponential backoff
# (~1, 2, 4 ... s plus jitter) when given num_retries. 7 tries waits up to ~2 minutes in
# total, which outlasts a per-minute window; past that the error propagates.
NUM_RETRIES = 7


class GmailNotConnectedError(Exception):
    """No usable login: never signed in, or the token expired (Testing mode: 7 days)."""


@dataclass(frozen=True)
class GmailMessage:
    gmail_id: str
    message_id: str
    sender: str
    subject: str
    reply_to: str | None
    text: str
    html: str
    received_at: datetime
    # Calendar invites (.ics files) as text. The only attachments that are read.
    invites: tuple[str, ...] = ()


def _save_token(credentials: Credentials, token_path: Path) -> None:
    """Write the token readable by the owner only: it grants access to the mailbox."""
    token_path.parent.mkdir(parents=True, exist_ok=True)
    token_path.write_text(credentials.to_json())  # type: ignore[no-untyped-call]
    os.chmod(token_path, 0o600)


def load_credentials(
    client_secrets_path: Path, token_path: Path, *, interactive: bool = False
) -> Credentials:
    """Return valid credentials, refreshing them if needed.

    Without `interactive`, never opens a browser: the background sync has no one to click.
    It raises GmailNotConnectedError instead, with the command to run. The login script
    passes interactive=True to run the browser flow.
    """
    credentials: Credentials | None = None
    if token_path.is_file():
        credentials = Credentials.from_authorized_user_file(  # type: ignore[no-untyped-call]
            str(token_path), GMAIL_SCOPES
        )

    if credentials is not None and credentials.valid:
        return credentials

    if credentials is not None and credentials.expired and credentials.refresh_token:
        try:
            credentials.refresh(Request())  # type: ignore[no-untyped-call]
            _save_token(credentials, token_path)
            return credentials
        except RefreshError:
            # Testing-mode tokens die after 7 days; a revoked grant lands here too.
            logger.warning("Gmail token could not be refreshed; a new login is needed")

    if not interactive:
        raise GmailNotConnectedError(
            "Gmail is not connected or the login expired. "
            "Run: cd backend && uv run python -m app.scripts.gmail_login"
        )
    if not client_secrets_path.is_file():
        raise GmailNotConnectedError(
            f"No OAuth client file at {client_secrets_path}. "
            "Download it from Google Cloud (see docs/self-hosting.md, section 3)."
        )
    flow = InstalledAppFlow.from_client_secrets_file(str(client_secrets_path), GMAIL_SCOPES)
    new_credentials: Credentials = flow.run_local_server(port=0)
    _save_token(new_credentials, token_path)
    return new_credentials


def has_saved_login(token_path: Path) -> bool:
    """A saved token that is valid now or can be refreshed. Reads the file only: no network
    call, no refresh, no write. An expired Testing-mode login only shows at the next sync
    (its fetch_error on the status page)."""
    if not token_path.is_file():
        return False
    try:
        credentials = Credentials.from_authorized_user_file(  # type: ignore[no-untyped-call]
            str(token_path), GMAIL_SCOPES
        )
    except ValueError:
        return False
    return bool(credentials.valid or credentials.refresh_token)


def build_gmail_service(credentials: Credentials) -> Any:
    """The Gmail API client. cache_discovery=False: the file cache only logs warnings."""
    return build("gmail", "v1", credentials=credentials, cache_discovery=False)


def _decode(data: str) -> str:
    """Gmail bodies are base64url without padding."""
    return base64.urlsafe_b64decode(data + "=" * (-len(data) % 4)).decode("utf-8", "replace")


def _walk_parts(part: dict[str, Any]) -> Iterator[dict[str, Any]]:
    yield part
    for child in part.get("parts") or []:
        yield from _walk_parts(child)


def _bodies(payload: dict[str, Any]) -> tuple[str, str]:
    """(text/plain, text/html) of a message payload, the first of each, skipping attachments."""
    text = html = ""
    for part in _walk_parts(payload):
        if part.get("filename"):
            continue  # an attachment, even if it is a .txt or .html file
        data = (part.get("body") or {}).get("data")
        if not data:
            continue
        mime = part.get("mimeType", "")
        if mime == "text/plain" and not text:
            text = _decode(data)
        elif mime == "text/html" and not html:
            html = _decode(data)
    return text, html


def _is_invite(part: dict[str, Any]) -> bool:
    mime = part.get("mimeType", "").lower()
    name = (part.get("filename") or "").lower()
    return mime in ("text/calendar", "application/ics") or name.endswith(".ics")


def _load_invites(service: Any, message: dict[str, Any]) -> None:
    """Fetch the invite files Gmail left out of the message, into the message itself.

    Gmail sends an attachment as an id. Only invites are fetched, and only small ones. If that
    fails the email goes on without its invite: its text may still name the date.
    """
    for part in _walk_parts(message.get("payload") or {}):
        body = part.get("body") or {}
        attachment_id = body.get("attachmentId")
        if not (_is_invite(part) and attachment_id) or body.get("size", 0) > MAX_INVITE_CHARS:
            continue
        try:
            attachment = (
                service.users()
                .messages()
                .attachments()
                .get(userId="me", messageId=message["id"], id=attachment_id)
                .execute(num_retries=NUM_RETRIES)
            )
        except HttpError as error:
            logger.warning(
                "Invite of Gmail message %s not fetched: %s", message["id"], error.status_code
            )
            continue
        body["data"] = attachment.get("data", "")


def parse_message(raw: dict[str, Any]) -> GmailMessage:
    """A messages.get(format="full") response -> GmailMessage.

    received_at comes from Gmail's internalDate (when Gmail received it, in ms), which is
    always present and in UTC, unlike the free-text Date header. A message with no
    Message-ID header gets a stable stand-in built from Gmail's own id.
    """
    payload = raw.get("payload") or {}
    headers = {h["name"].lower(): h["value"] for h in payload.get("headers") or []}
    text, html = _bodies(payload)
    if not text and not html:
        # Large parts come as attachmentId with no inline data; keep Gmail's own snippet
        # rather than storing an empty body.
        text = unescape(raw.get("snippet") or "")
    return GmailMessage(
        gmail_id=raw["id"],
        message_id=headers.get("message-id") or f"<gmail-{raw['id']}@jobbear.local>",
        sender=headers.get("from", ""),
        subject=headers.get("subject", ""),
        reply_to=headers.get("reply-to"),
        text=text,
        html=html,
        received_at=datetime.fromtimestamp(int(raw["internalDate"]) / 1000, tz=UTC),
        invites=tuple(
            _decode(data)
            for part in _walk_parts(payload)
            if _is_invite(part) and (data := (part.get("body") or {}).get("data"))
        ),
    )


def build_query(since: datetime, filter_query: str) -> str:
    """Gmail search: received after `since` (Unix seconds, exact) and matching the filter."""
    after = f"after:{int(since.timestamp())}"
    return f"{after} ({filter_query})" if filter_query.strip() else after


def list_message_ids(service: Any, query: str, limit: int) -> list[str]:
    """Ids of messages matching `query`, newest first (Gmail's order), at most `limit`."""
    ids: list[str] = []
    page_token: str | None = None
    while len(ids) < limit:
        response = (
            service.users()
            .messages()
            .list(
                userId="me",
                q=query,
                maxResults=min(LIST_PAGE_SIZE, limit - len(ids)),
                pageToken=page_token,
            )
            .execute(num_retries=NUM_RETRIES)
        )
        ids += [message["id"] for message in response.get("messages") or []]
        page_token = response.get("nextPageToken")
        if not page_token:
            break
    return ids[:limit]


def get_message(service: Any, gmail_id: str) -> GmailMessage:
    raw = (
        service.users()
        .messages()
        .get(userId="me", id=gmail_id, format="full")
        .execute(num_retries=NUM_RETRIES)
    )
    _load_invites(service, raw)
    return parse_message(raw)

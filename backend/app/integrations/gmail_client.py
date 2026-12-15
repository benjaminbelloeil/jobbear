"""Read-only Gmail access (v2; v1 receives emails by forwarding).

Scope: https://www.googleapis.com/auth/gmail.readonly (never request more).

Fetching:
    Fetch messages received since the last successful sync (use the newest
    emails.received_at as the cursor, or a stored checkpoint). Skip messages whose
    message_id is already in the emails table.

Matching lives in app/integrations/matching.py (provider-neutral, shared with the
forwarding intake): pass each message's sender and subject to match_application.

Docs: https://developers.google.com/gmail/api/quickstart/python
"""

from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

GMAIL_SCOPES = ["https://www.googleapis.com/auth/gmail.readonly"]


@dataclass(frozen=True)
class GmailMessage:
    message_id: str
    sender: str
    subject: str
    snippet: str
    received_at: datetime


def load_credentials(client_secrets_path: Path, token_path: Path) -> Any:
    """Load cached OAuth credentials, refreshing or running the local OAuth flow if needed."""
    # TODO(me): google_auth_oauthlib.flow.InstalledAppFlow + google.oauth2.credentials.
    raise NotImplementedError


def build_gmail_service(credentials: Any) -> Any:
    """Build the Gmail API client (googleapiclient.discovery.build)."""
    # TODO(me): implement.
    raise NotImplementedError


def fetch_messages_since(service: Any, since: datetime | None) -> list[GmailMessage]:
    """Fetch messages received after `since` (all recent ones if None), handling pagination."""
    # TODO(me): users().messages().list(q="after:...") then .get() each (metadata format).
    raise NotImplementedError

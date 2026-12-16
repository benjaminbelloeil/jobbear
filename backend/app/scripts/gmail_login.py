"""Connect JobBear to your Gmail, read-only. Run once, and again when the login expires.

Usage:
    cd backend && uv run python -m app.scripts.gmail_login

Opens a browser to Google's consent screen, then saves the token to
settings.google_token_path. Set GMAIL_ENABLED=true in .env afterwards so the email sync
fetches from Gmail. In Testing mode Google expires the login after 7 days: the sync then
reports "Gmail is not connected" and you run this again. Setup: docs/self-hosting.md (section 3).
"""

import sys

from app.config import settings
from app.integrations.gmail_client import (
    GmailNotConnectedError,
    build_gmail_service,
    load_credentials,
)


def main() -> int:
    try:
        credentials = load_credentials(
            settings.google_client_secrets_path, settings.google_token_path, interactive=True
        )
    except GmailNotConnectedError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    profile = build_gmail_service(credentials).users().getProfile(userId="me").execute()
    print(f"Connected to {profile['emailAddress']} (read-only).")
    print(f"Token saved to {settings.google_token_path}.")
    if not settings.gmail_enabled:
        print("Next: set GMAIL_ENABLED=true in .env and restart the API.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

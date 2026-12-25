"""When a forwarded email was really sent.

The forward writes the original time as the user's mail program shows it, without a time zone.
The browser tells us the user's zone (PATCH /preferences); the server reads the time with it.
"""

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.integrations.classifier import ClassificationResult
from app.integrations.text_dates import find_dates
from app.models import Application, CalendarEvent, CalendarEventKind, Email, EmailClassification
from app.schemas.email import InboundEmail
from app.services.email_intake import store_inbound_email
from app.services.email_sync import sync_emails
from app.services.user_settings import user_zone
from tests.conftest import default_user

OUTLOOK = """________________________________
From: Nimbus Labs <no-reply@greenhouse.io>
Sent: {sent}
To: alex@outlook.example <alex@outlook.example>
Subject: Thank you for applying to Nimbus Labs

{body}"""
GMAIL = """---------- Forwarded message ---------
From: Nimbus Labs <no-reply@greenhouse.io>
Date: {sent}
Subject: Thank you for applying to Nimbus Labs
To: <alex@gmail.example>


{body}"""
BODY = "Thank you for applying to the Backend Engineer role at Nimbus Labs."


def forward(
    db: Session, sent: str, arrived: datetime, *, block: str = OUTLOOK, body: str = BODY
) -> Email:
    email = store_inbound_email(
        db,
        InboundEmail(
            message_id=f"<{sent}@example.com>",
            sender="Alex <alex@outlook.example>",
            subject="Fw: Thank you for applying to Nimbus Labs",
            received_at=arrived,
            text=block.format(sent=sent, body=body),
        ),
        default_user(db).id,
    )
    assert email is not None
    return email


def live_in(client: TestClient, zone: str) -> None:
    assert client.patch("/preferences", json={"time_zone": zone}).json()["time_zone"] == zone


@pytest.mark.parametrize(
    ("zone", "block", "sent", "expected"),
    [
        (
            "America/Mexico_City",
            OUTLOOK,
            "Thursday, December 24, 2026 2:41 PM",
            datetime(2026, 12, 24, 20, 41, tzinfo=UTC),
        ),
        (
            "America/Mexico_City",
            GMAIL,
            "Thu, Dec 24, 2026 at 2:41\u202fPM",
            datetime(2026, 12, 24, 20, 41, tzinfo=UTC),
        ),
        (
            "Europe/Zurich",
            GMAIL,
            "Do., 24. Dez. 2026 um 14:41 Uhr",
            datetime(2026, 12, 24, 13, 41, tzinfo=UTC),
        ),
        # Summer time is an hour more, so the offset must come from the day itself.
        (
            "Europe/Zurich",
            OUTLOOK,
            "Friday, July 24, 2026 2:41 PM",
            datetime(2026, 7, 24, 12, 41, tzinfo=UTC),
        ),
    ],
)
def test_the_time_is_read_in_the_users_zone(
    client: TestClient, db_session: Session, zone: str, block: str, sent: str, expected: datetime
) -> None:
    live_in(client, zone)
    email = forward(db_session, sent, datetime(2026, 12, 25, 9, tzinfo=UTC), block=block)
    assert email.received_at == expected


def test_a_time_later_than_the_arrival_is_not_believed(
    client: TestClient, db_session: Session
) -> None:
    """The mail program was on another zone: when the email reached us is the better answer."""
    live_in(client, "America/Los_Angeles")
    arrived = datetime(2026, 12, 24, 13, 42, tzinfo=UTC)
    assert forward(db_session, "December 24, 2026 2:41 PM", arrived).received_at == arrived


def test_without_a_zone_the_time_is_read_as_before(db_session: Session) -> None:
    email = forward(db_session, "December 24, 2026 2:41 PM", datetime(2026, 12, 25, tzinfo=UTC))
    assert email.received_at == datetime(2026, 12, 24, 14, 41, tzinfo=UTC)


def test_applied_on_and_deadlines_use_the_users_day(
    client: TestClient, db_session: Session
) -> None:
    """9 PM in Mexico City is already the next day in UTC."""
    live_in(client, "America/Mexico_City")
    arrived = datetime(2026, 12, 10, 3, 1, tzinfo=UTC)
    forward(db_session, "Wednesday, December 9, 2026 9:00 PM", arrived)

    def read(label: EmailClassification) -> None:
        result = ClassificationResult(
            classification=label,
            confidence=0.97,
            company_guess="Nimbus Labs",
            position_guess="Backend Engineer",
        )
        sync_emails(db_session, lambda _s, _t: result, threshold=0.8, now=datetime.now(UTC))

    read(EmailClassification.CONFIRMATION)
    assert db_session.query(Application).one().applied_at == date(2026, 12, 9)

    test = f"{BODY} Please complete this assessment by tomorrow."
    forward(db_session, "Wednesday, December 9, 2026 9:30 PM", arrived, body=test)
    # Arrives after it was "sent" at 9:30 PM, so give it time to have been.
    read(EmailClassification.OA_INVITE)
    assert db_session.query(CalendarEvent).one().day == date(2026, 12, 10)


def test_48_hours_are_48_hours_when_the_clocks_change() -> None:
    zurich = ZoneInfo("Europe/Zurich")
    received = datetime(2026, 10, 24, 10, tzinfo=UTC)  # the clocks go back that night
    text = "Please complete the assessment within 48 hours."
    (found,) = find_dates(text, received, CalendarEventKind.ASSESSMENT, zurich)
    assert found.starts_at == received + timedelta(hours=48)


def test_an_unknown_zone_is_refused(client: TestClient, db_session: Session) -> None:
    for zone in ("Mars/Olympus", "../etc/passwd", ""):
        assert client.patch("/preferences", json={"time_zone": zone}).status_code == 422
    assert user_zone(db_session, default_user(db_session).id) == UTC

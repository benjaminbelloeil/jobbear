import hashlib
from datetime import date, datetime
from typing import Annotated, Any, Literal

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationInfo,
    field_validator,
)

from app.integrations.email_parsing import decode_header_text, storable
from app.integrations.invites import MAX_INVITE_CHARS
from app.models.enums import ApplicationStatus, EmailClassification

MAX_INVITE_FILES = 5


class EmailRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    application_id: int | None
    message_id: str
    sender: str
    subject: str
    reply_to: str | None
    snippet: str | None
    links: list[str]
    received_at: datetime
    classification: EmailClassification | None
    confidence: float | None
    company_guess: str | None
    position_guess: str | None
    location_guess: str | None
    reviewed_at: datetime | None
    processed_at: datetime | None


class ReviewEmailRead(EmailRead):
    """An email in the Inbox. `unfinished`: it says the application was not sent yet;
    `finish_url` is where to finish it, when the email makes that clear."""

    unfinished: bool = False
    finish_url: str | None = None
    # For an unmatched email: the application it seems to be about, under another company's name.
    suggested_application_id: int | None = None


class ApplicationEmailRead(BaseModel):
    """One of an application's emails, enough to recognise it and find it in a mailbox."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    # The email's own ID, the same in the user's mailbox: opens the original, attachments included.
    message_id: str
    # The mailbox it was forwarded from, when that is known: the original is there.
    forwarded_from: Literal["gmail", "outlook"] | None
    sender: str
    subject: str
    snippet: str | None
    received_at: datetime
    classification: EmailClassification | None


class EmailBodyRead(BaseModel):
    """GET /emails/{id}/body: the whole text of one email, to read before deciding.

    Plain text, HTML already converted. Null for old emails stored without it.
    """

    model_config = ConfigDict(from_attributes=True)

    body_text: str | None


# APPLICATION: where to finish an application the email says was not sent.
# ADDED: one the user put there.
LinkKind = Literal["APPLICATION", "ASSESSMENT", "SCHEDULING", "POSTING", "OTHER", "ADDED"]


class LinkRead(BaseModel):
    """One of an application's links: found in an email, its job posting, or the user's own."""

    kind: LinkKind
    url: str
    # The user's name for it, or the words the email put on it. The sender wrote those, so they
    # are never proof of where it goes.
    text: str | None = None
    # Only on a link from an email.
    sender: str | None = None
    # When the email arrived or the user added it. The posting has none.
    found_at: datetime | None = None
    # Only on the user's own, which they can remove.
    id: int | None = None


class EmailSyncResult(BaseModel):
    """Counts from one sync pass (services.email_sync.sync_emails).

    fetched: new emails stored from Gmail before processing (0 when Gmail is off).
    fetch_error: why the Gmail fetch failed, if it did; the stored emails are still processed.
    processed: emails that went through the pipeline and got `processed_at`.
    matched: of those, linked to an application.
    created: of the matched ones, applications added from a confirmation email.
    auto_updated: of those, the status was changed without asking.
    needs_review: of those, left for the review queue.
    errors: emails that failed and stay unprocessed; the next pass retries them.
    stopped_early: the pass gave up after several failures in a row (provider down?).
    over_limit: emails left waiting because their account reached its daily AI limit.
    """

    fetched: int = 0
    processed: int = 0
    matched: int = 0
    created: int = 0
    auto_updated: int = 0
    needs_review: int = 0
    errors: int = 0
    stopped_early: bool = False
    over_limit: int = 0
    fetch_error: str | None = None


# Where an email ended up (services.email_activity explains each one).
EmailOutcome = Literal["updated", "asked", "filed", "unread"]


class EmailDay(BaseModel):
    """Emails received on one UTC day, by where they ended up."""

    day: date
    updated: int
    asked: int
    filed: int
    unread: int


class EmailRecord(BaseModel):
    """One email and what the AI made of it. No subject or text: the log doesn't need them."""

    id: int
    sender: str
    received_at: datetime
    classification: EmailClassification | None
    confidence: float | None
    outcome: EmailOutcome


class StoredCounts(BaseModel):
    """Rows kept for this account, all time."""

    emails: int
    applications: int
    status_changes: int


class EmailActivity(BaseModel):
    """GET /emails/activity. received = updated + asked + filed + unread, over the period."""

    days: list[EmailDay]
    received: int
    updated: int
    asked: int
    filed: int
    unread: int
    # In the Inbox right now, whenever they arrived.
    waiting: int
    # Whole percents, one per email that could change a status. For the threshold preview.
    sureness: list[int]
    recent: list[EmailRecord]
    stored: StoredCounts


class InboundEmail(BaseModel):
    """What the email receiver POSTs to /emails/inbound (see tests/fixtures/inbound_email.json).

    `message_id` is the email's own Message-ID header, so it identifies the email however it
    arrived. `received_at` must carry a time zone: the column is timestamptz.

    Headers that are too long are cut, not refused: the receiver answers a refusal by
    bouncing the email, and a long subject is no reason to lose one.
    """

    message_id: str = Field(min_length=1, max_length=255)
    sender: str = Field(min_length=1, max_length=500)
    subject: str = Field(default="", max_length=1000)
    received_at: AwareDatetime
    text: str = ""
    # Optional: receivers that have the HTML part send it too. Links come from both, and
    # an HTML-only email gets its text from here.
    html: str = ""
    # Calendar invites (.ics files) as text. Optional: older receivers don't send them.
    invites: list[str] = []
    reply_to: str | None = Field(default=None, max_length=500)
    # The address it was delivered to (the envelope recipient), e.g. u-abc123@in.jobbear.org.
    # Picks the account when per-user addresses are on (services/forwarding.py).
    recipient: str | None = Field(default=None, max_length=320)

    @field_validator("*", mode="before")
    @classmethod
    def _storable(cls, value: Any) -> Any:
        """One hidden character must not lose an email: the receiver bounces what we refuse."""
        return storable(value) if isinstance(value, str) else value

    @field_validator("invites", mode="before")
    @classmethod
    def _usable_invites(cls, value: Any) -> Any:
        """Drop what can't be an invite instead of refusing it: that would bounce the email."""
        if not isinstance(value, list):
            return []
        files = [file for file in value if isinstance(file, str) and len(file) <= MAX_INVITE_CHARS]
        return files[:MAX_INVITE_FILES]

    @field_validator("message_id", mode="before")
    @classmethod
    def _fit_message_id(cls, value: Any) -> Any:
        """Hash an overlong id: cutting it could make two different emails look the same."""
        if not isinstance(value, str):
            return value
        value = value.strip()
        if len(value) <= 255:
            return value
        return f"<sha256-{hashlib.sha256(value.encode()).hexdigest()}@jobbear>"

    @field_validator("sender", "subject", "reply_to", mode="before")
    @classmethod
    def _readable_header(cls, value: Any, info: ValidationInfo) -> Any:
        if not isinstance(value, str):
            return value
        return decode_header_text(value)[: 1000 if info.field_name == "subject" else 500]


class InboundEmailResult(BaseModel):
    stored: bool
    id: int | None = None


class ReviewApplyRequest(BaseModel):
    """Body of POST /emails/{id}/apply.

    `application_id` may be left out when the email is already matched; send it to link an
    unmatched email or to correct a wrong match. Leave out `to_status` to only link the email
    (e.g. a confirmation that needs no status change).
    """

    application_id: int | None = None
    to_status: ApplicationStatus | None = None
    # For an email that says the application isn't finished. None = not said.
    finished: bool | None = None


class ReviewAddRequest(BaseModel):
    """Body of POST /emails/{id}/application: the details, as the user left them."""

    company: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    position: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
    location: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] | None = None
    # The day the email arrived when left out.
    applied_at: date | None = None
    # For an email that says the application isn't finished. None = not said.
    finished: bool | None = None

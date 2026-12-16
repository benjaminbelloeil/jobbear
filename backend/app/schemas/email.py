from datetime import datetime

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator

from app.models.enums import ApplicationStatus, EmailClassification


class EmailRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    application_id: int | None
    message_id: str
    sender: str
    subject: str
    snippet: str | None
    received_at: datetime
    classification: EmailClassification | None
    confidence: float | None
    reviewed_at: datetime | None
    processed_at: datetime | None


class EmailSyncResult(BaseModel):
    """Counts from one sync pass (services.email_sync.sync_emails).

    processed: emails that went through the pipeline and got `processed_at`.
    matched: of those, linked to an application.
    auto_updated: of those, the status was changed without asking.
    needs_review: of those, left for the review queue.
    errors: emails that failed and stay unprocessed; the next pass retries them.
    stopped_early: the pass gave up after several failures in a row (provider down?).
    """

    processed: int = 0
    matched: int = 0
    auto_updated: int = 0
    needs_review: int = 0
    errors: int = 0
    stopped_early: bool = False


class InboundEmail(BaseModel):
    """What the email receiver POSTs to /emails/inbound (see tests/fixtures/inbound_email.json).

    `message_id` is the email's own Message-ID header, so it identifies the email however it
    arrived. `received_at` must carry a time zone: the column is timestamptz.
    """

    message_id: str = Field(min_length=1, max_length=255)
    sender: str = Field(min_length=1, max_length=500)
    subject: str = Field(default="", max_length=1000)
    received_at: AwareDatetime
    text: str = ""

    @field_validator("message_id", "sender", "subject")
    @classmethod
    def _strip(cls, value: str) -> str:
        return value.strip()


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

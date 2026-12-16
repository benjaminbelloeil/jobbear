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
    fetched: int
    matched: int
    unmatched: int
    status_updates: int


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

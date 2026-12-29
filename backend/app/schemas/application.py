from datetime import date, datetime
from enum import StrEnum
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field, StringConstraints

from app.models.enums import ApplicationSource, ApplicationStatus, NextAction
from app.schemas.company import CompanyRead

# Long postings run to about 10,000 characters.
MAX_POSTING_LENGTH = 30_000


def _blank_is_none(value: str | None) -> str | None:
    return (value or "").strip() or None


PostingText = Annotated[
    str | None, Field(max_length=MAX_POSTING_LENGTH), AfterValidator(_blank_is_none)
]


def _web_link(value: str | None) -> str | None:
    """The page turns this into a link to click, so "javascript:..." must never be stored."""
    if value and not value.strip().lower().startswith(("http://", "https://")):
        raise ValueError("Paste the full link, starting with https://")
    return value


JobLink = Annotated[str | None, Field(max_length=1000), AfterValidator(_web_link)]


class LinkCreate(BaseModel):
    """A link the user adds to an application."""

    url: Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=1, max_length=1000),
        AfterValidator(_web_link),
    ]
    label: Annotated[
        str | None,
        Field(max_length=120),
        AfterValidator(_blank_is_none),
    ] = None


class ApplicationBase(BaseModel):
    company_id: int
    position: str = Field(min_length=1, max_length=300)
    job_url: str | None = Field(default=None, max_length=1000)
    source: ApplicationSource = ApplicationSource.ATS
    location: str | None = Field(default=None, max_length=200)
    remote: bool = False
    applied_at: date
    notes: str | None = None
    # The resume version that was sent, if recorded.
    resume_id: int | None = None


class ApplicationCreate(ApplicationBase):
    job_url: JobLink = None
    posting_text: PostingText = None


class ApplicationUpdate(BaseModel):
    """Partial update. Status is changed only via POST /applications/{id}/status."""

    company_id: int | None = None
    position: str | None = Field(default=None, min_length=1, max_length=300)
    job_url: JobLink = None
    source: ApplicationSource | None = None
    location: str | None = Field(default=None, max_length=200)
    remote: bool | None = None
    next_action: NextAction | None = None
    applied_at: date | None = None
    notes: str | None = None
    # The resume version that was sent, if recorded.
    resume_id: int | None = None
    posting_text: PostingText = None


class ApplicationRead(ApplicationBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    status: ApplicationStatus
    next_action: NextAction
    last_activity_at: datetime | None
    followed_up_at: datetime | None
    created_at: datetime
    updated_at: datetime
    company: CompanyRead | None = None


class ApplicationDetail(ApplicationRead):
    """One application with its job description, which the list leaves out for its size."""

    posting_text: str | None
    posting_saved_at: datetime | None
    # Set when JobBear found the text on the company's own job board.
    posting_source_url: str | None


class ContactSource(StrEnum):
    EMAIL = "EMAIL"  # someone at the company wrote from it
    SAVED = "SAVED"  # the user typed it
    POSTING = "POSTING"
    WEBSITE = "WEBSITE"


class ContactRead(BaseModel):
    """Who to write to about an application, and how JobBear knows."""

    address: str | None
    source: ContactSource | None = None
    # The page of the company's website that has it.
    page: str | None = None
    # No address yet, but there is a website to search: POST /applications/{id}/contact/search.
    can_search: bool = False


class ContactUpdate(BaseModel):
    """The address the user typed. It is kept for the whole company."""

    address: EmailStr = Field(max_length=320)


class StatusChangeRequest(BaseModel):
    to_status: ApplicationStatus
    note: str | None = None


class ApplicationSort(StrEnum):
    APPLIED_AT_DESC = "-applied_at"
    APPLIED_AT_ASC = "applied_at"
    LAST_ACTIVITY_DESC = "-last_activity_at"
    COMPANY_ASC = "company"
    OWN_STEPS_FIRST = "own_steps"


class ApplicationPage(BaseModel):
    items: list[ApplicationRead]
    total: int
    page: int
    page_size: int

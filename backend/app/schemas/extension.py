from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import ApplicationStatus
from app.schemas.application import JobLink, PostingText


class ConnectionCreate(BaseModel):
    # The SHA-256 of the extension's key, never the key.
    key_hash: str = Field(pattern=r"^[0-9a-f]{64}$")


class ConnectionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime


class ExtensionAccount(BaseModel):
    email: str


class JobSeen(BaseModel):
    """What the extension can tell about the job on the page."""

    job_url: JobLink = None
    company: str = Field(default="", max_length=200)
    position: str = Field(default="", max_length=300)
    location: str | None = Field(default=None, max_length=200)


class SavedJob(BaseModel):
    """An application the user already has for that job."""

    id: int
    company: str
    position: str
    status: ApplicationStatus
    applied_at: date
    has_posting: bool


class JobCheck(BaseModel):
    saved: SavedJob | None


class PostingFound(BaseModel):
    posting_text: str
    location: str | None
    remote: bool
    # Set when it was found on the company's own job board, for the user to check.
    source_url: str | None


class JobSave(JobSeen):
    company: str = Field(min_length=1, max_length=200)
    position: str = Field(min_length=1, max_length=300)
    remote: bool = False
    # The user's own today: the server's date can be a day off.
    applied_at: date
    posting_text: PostingText = None
    posting_source_url: JobLink = None
    # The application it belongs to, when the user already has one (from POST /extension/check).
    application_id: int | None = None
    # The user looked at the application JobBear found and says this is another job.
    separate: bool = False


class JobSaved(SavedJob):
    # False when an application the user already had was completed instead.
    created: bool

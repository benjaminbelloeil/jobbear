from datetime import datetime

from pydantic import BaseModel


class ResumeRead(BaseModel):
    """A resume version and how the applications sent with it did. Never the PDF itself."""

    id: int
    name: str
    file_name: str
    size_bytes: int
    is_default: bool
    created_at: datetime
    updated_at: datetime
    applications: int
    replies: int
    interviews: int
    response_rate: float
    interview_rate: float

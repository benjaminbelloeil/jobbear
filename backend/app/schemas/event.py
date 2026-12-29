from datetime import datetime

from pydantic import BaseModel, ConfigDict

from app.models.enums import ApplicationStatus, EventSource


class StatusEventRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    application_id: int
    from_status: ApplicationStatus | None
    to_status: ApplicationStatus
    source: EventSource
    occurred_at: datetime
    note: str | None
    # The email that caused the change, one of GET /applications/{id}/emails.
    email_id: int | None
    # Set on an undo: the id of the change it takes back.
    undoes_id: int | None

from datetime import date, datetime, time
from typing import Literal

from pydantic import AwareDatetime, BaseModel

from app.models.enums import CalendarEventKind, DateDoubt


class CalendarItem(BaseModel):
    """Something on the calendar. `starts_at` when the time is known, else only `day`.

    For an assessment, a decision or an unfinished application, `starts_at` is when it is due.
    """

    # None when it is worked out, not stored, so it can't be removed: a follow-up, or an
    # application to finish that has no deadline.
    id: int | None
    kind: Literal["INTERVIEW", "ASSESSMENT", "DECISION", "APPLICATION", "FOLLOW_UP"]
    # The invite's own words (plain text, written by the sender).
    title: str | None
    application_id: int
    company: str
    position: str
    day: date
    starts_at: datetime | None
    ends_at: datetime | None
    # The call or the test, when a site we know hosts it.
    link: str | None


class CurrentTime(BaseModel):
    day: date
    starts_at: datetime | None


class CalendarQuestion(BaseModel):
    """A date JobBear isn't sure about. No link: it may come from a stranger."""

    id: int
    kind: CalendarEventKind
    title: str | None
    application_id: int
    company: str
    position: str
    day: date
    starts_at: datetime | None
    ends_at: datetime | None
    # The time as written, when its time zone is missing.
    local_time: time | None
    doubt: DateDoubt
    sender: str
    quote: str | None
    # A change to an event on the calendar: what it says now, and whether this calls it off.
    current: CurrentTime | None
    cancels: bool


class CalendarRead(BaseModel):
    events: list[CalendarItem]
    questions: list[CalendarQuestion]


class ConfirmEvent(BaseModel):
    """Body of POST /calendar/{id}/confirm. Empty = the date is right as it is.

    `starts_at` needs a time zone: the browser knows the user's, the server doesn't.
    """

    day: date | None = None
    starts_at: AwareDatetime | None = None

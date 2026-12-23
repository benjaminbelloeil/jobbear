"""Read calendar invites (.ics files) into plain values.

The file comes from whoever wrote the email, so it is hostile until proven otherwise:
    - it is cut off at MAX_INVITE_CHARS and MAX_EVENTS_PER_FILE;
    - repeat rules are never expanded: a repeating event is its first date. The file's own time
      zone definitions are removed before parsing, because the library would expand *their*
      repeat rules, and "every second since 1970" would hang the server;
    - a file that can't be read gives no events. It never raises, so it can't lose the email;
    - links are only collected (http and https), never opened.

A time counts as exact only when it is in UTC or in a zone the server knows by name (IANA, or
Outlook's own names). Otherwise `starts_at` is None and the wall-clock time is kept as written.
"""

import logging
import re
from datetime import UTC, date, datetime, time
from typing import Any
from zoneinfo import ZoneInfo, available_timezones

from icalendar import Calendar
from icalendar.timezone.windows_to_olson import WINDOWS_TO_OLSON
from pydantic import BaseModel

from app.integrations.email_parsing import extract_links, storable

logger = logging.getLogger(__name__)

MAX_INVITE_CHARS = 100_000
MAX_EVENTS_PER_FILE = 10
MAX_TITLE = 300
MAX_UID = 255
MAX_LINKS_PER_EVENT = 5
YEARS = range(2000, 2100)

# Long lines are folded: a line break and a space in the middle of anything, even of a name.
_FOLD = re.compile(r"\r?\n[ \t]")
_ZONE_NAMES = frozenset(available_timezones())
# REPLY and COUNTER are somebody's answer to an invite, REFRESH a request to send it again.
_EVENT_METHODS = frozenset({"", "PUBLISH", "REQUEST", "ADD", "CANCEL"})


class Invite(BaseModel):
    """One event from an invite. Stored with the email as JSON; the file itself is not kept."""

    uid: str | None = None
    sequence: int = 0
    cancelled: bool = False
    title: str | None = None
    # The day as the invite writes it, in its own zone.
    day: date
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    # The time as written, when its zone is missing or unknown.
    local_time: time | None = None
    links: list[str] = []


def _without_time_zones(text: str) -> str:
    """The file, unfolded, minus its VTIMEZONE blocks (see the module docstring)."""
    kept: list[str] = []
    inside = False
    for line in _FOLD.sub("", text).splitlines():
        upper = line.upper()
        if "VTIMEZONE" in upper and upper.lstrip().startswith(("BEGIN", "END")):
            inside = upper.lstrip().startswith("BEGIN")
        elif not inside:
            kept.append(line)
    return "\r\n".join(kept)


def _zone(name: str) -> ZoneInfo | None:
    name = name.strip().strip('"')
    name = WINDOWS_TO_OLSON.get(name, name)
    return ZoneInfo(name) if name in _ZONE_NAMES else None


def _exact(prop: Any) -> datetime | None:
    """A DTSTART or DTEND in UTC, or None if it is a day or its zone isn't known."""
    value = prop.dt
    if not isinstance(value, datetime):
        return None
    if value.tzinfo is None:
        zone = _zone(str(prop.params.get("TZID", "")))
        if zone is None:
            return None
        value = value.replace(tzinfo=zone)
    return value.astimezone(UTC)


def _text(event: Any, name: str) -> str:
    value = event.get(name)
    # A property written twice comes as a list; the first one is enough.
    return storable(str(value[0] if isinstance(value, list) else value)) if value else ""


def _read_event(event: Any, method: str) -> Invite | None:
    prop = event.get("DTSTART")
    if prop is None or isinstance(prop, list):
        return None
    written = prop.dt
    if written.year not in YEARS:
        return None
    starts_at = _exact(prop)
    ends_at = None
    if starts_at is not None:
        end, duration = event.get("DTEND"), event.get("DURATION")
        if end is not None:
            ends_at = _exact(end)
        elif duration is not None:
            ends_at = starts_at + duration.dt
        if ends_at is not None and (ends_at <= starts_at or ends_at.year not in YEARS):
            ends_at = None
    has_time = isinstance(written, datetime)
    uid = _text(event, "UID")
    # One changed date of a repeating event has the series' UID, so its date tells it apart.
    if uid and event.get("RECURRENCE-ID") is not None:
        uid = f"{uid}#{event.get('RECURRENCE-ID').dt.isoformat()}"
    where = "\n".join(
        _text(event, name)
        for name in ("X-GOOGLE-CONFERENCE", "X-MICROSOFT-SKYPETEAMSMEETINGURL", "LOCATION", "URL")
    )
    return Invite(
        # An id too long to store can't be cut: two different events could end up the same.
        uid=uid if 0 < len(uid) <= MAX_UID else None,
        sequence=min(max(int(event.get("SEQUENCE", 0)), 0), 1_000_000),
        cancelled=method == "CANCEL" or _text(event, "STATUS").upper() == "CANCELLED",
        title=" ".join(_text(event, "SUMMARY").split())[:MAX_TITLE] or None,
        day=written.date() if has_time else written,
        starts_at=starts_at,
        ends_at=ends_at,
        local_time=written.time() if has_time and starts_at is None else None,
        links=extract_links(f"{where}\n{_text(event, 'DESCRIPTION')}")[:MAX_LINKS_PER_EVENT],
    )


def read_invite_file(text: str) -> list[Invite]:
    """The events in one .ics file, or none if it can't be read. Never raises."""
    if len(text) > MAX_INVITE_CHARS:
        return []
    invites: list[Invite] = []
    try:
        calendar: Any = Calendar.from_ical(_without_time_zones(storable(text)))
        method = _text(calendar, "METHOD").upper()
        if method not in _EVENT_METHODS:
            return []
        for event in calendar.walk("VEVENT")[:MAX_EVENTS_PER_FILE]:
            try:
                invite = _read_event(event, method)
            except Exception:
                continue  # one broken event doesn't spoil the others
            if invite is not None:
                invites.append(invite)
    except Exception as error:
        # Broad on purpose: a stranger wrote this file, and the email matters more than it.
        # Only the kind of error is logged: its message can quote the file.
        logger.info("Calendar invite not readable: %s", type(error).__name__)
        return []
    return invites

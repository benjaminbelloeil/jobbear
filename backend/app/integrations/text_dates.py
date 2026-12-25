"""Find interview times and deadlines in an email's text. Our own rules, no AI.

The rule behind all the others: a date is sure only when the words leave one reading.
Anything else comes back with a `doubt`, and the user is asked. Nothing is guessed silently:
    - a time needs a time zone ("2 PM ET"). "2 PM" alone, or a zone with two meanings (CST is
      Chicago and Shanghai), is kept as written;
    - 03/04/2027 is March or April, so it asks. 13/01/2027 can only be one day;
    - "Thursday" is the next one, "next Thursday" asks;
    - "within 7 days" counts from the moment the email arrived.

What a date is *for* comes from the words around it. In an interview email it needs a time
beside it, or words like "scheduled". In a test invite or an offer it needs a deadline word, so
"founded on 5 January" and "we'll reply within 5 days" are left alone.

English, German and Spanish, because those are the emails JobBear's users get.
"""

import re
import unicodedata
from dataclasses import dataclass, replace
from datetime import UTC, date, datetime, time, timedelta, tzinfo
from itertools import islice
from zoneinfo import ZoneInfo, available_timezones

from app.integrations.email_parsing import MONTHS
from app.models.enums import CalendarEventKind, DateDoubt

MAX_TEXT = 10_000
MAX_DATES = 40
MAX_TIMES = 80
MAX_FOUND = 10
MAX_QUOTE = 200
# How far a time may stand from its date: "Date: Tuesday, January 5\nTime: 2:00 PM".
TIME_AFTER, TIME_BEFORE = 80, 30
MAX_DEADLINE = timedelta(days=90)


@dataclass(frozen=True)
class FoundDate:
    """One date in the text. With `starts_at` it is exact; otherwise it is as written."""

    day: date
    quote: str
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    local_time: time | None = None
    doubt: DateDoubt | None = None


@dataclass(frozen=True)
class _Day:
    start: int
    end: int
    day: date | None = None  # None: a weekday, read once the time zone is known
    weekday: int | None = None
    offset: int | None = None  # today = 0, tomorrow = 1
    unclear: bool = False


@dataclass(frozen=True)
class _Time:
    start: int
    end: int
    begins: time
    ends: time | None
    zone: ZoneInfo | timedelta | None


# --- Words ---

# Short month names that are everyday English words ("5 out of 10").
_NOT_MONTHS = {"out", "set", "ago"}
_MONTH = "|".join(sorted(MONTHS.keys() - _NOT_MONTHS, key=len, reverse=True))
_WEEKDAYS = {
    name: number
    for number, names in enumerate(
        (
            "monday mon montag lunes",
            "tuesday tue tues dienstag martes",
            "wednesday wed mittwoch miercoles",
            "thursday thu thur thurs donnerstag jueves",
            "friday fri freitag viernes",
            "saturday sat samstag sabado",
            "sunday sun sonntag domingo",
        )
    )
    for name in names.split()
}
_WEEKDAY = "|".join(sorted(_WEEKDAYS, key=len, reverse=True))
# Alone, only whole names: "sun" and "sat" are words of their own.
_FULL_WEEKDAY = "|".join(name for name in _WEEKDAYS if len(name) > 5)

_DATE = re.compile(
    rf"\b(?P<mon1>{_MONTH})\b\.?\s{{1,3}}(?P<d1>\d{{1,2}})(?:st|nd|rd|th)?\b(?![:/])"
    r"(?:,?\s{1,3}(?P<y1>20\d\d)\b)?"
    rf"|\b(?P<d2>\d{{1,2}})(?:st|nd|rd|th|\.)?\s{{1,3}}(?:de\s|of\s)?(?P<mon2>{_MONTH})\b\.?"
    r"(?:,?\s{1,3}(?:de\s)?(?P<y2>20\d\d)\b)?"
    r"|\b(?P<y3>20\d\d)-(?P<m3>\d\d)-(?P<d3>\d\d)\b"
    r"|\b(?P<a4>\d{1,2})/(?P<b4>\d{1,2})/(?P<y4>20\d\d)\b"
    # Without a year, only beside a weekday or a time: "24/7" is not a date.
    rf"|(?:(?<=day )|(?<=day, ))(?P<a6>\d{{1,2}})/(?P<b6>\d{{1,2}})\b(?!/)"
    r"|\b(?P<a7>\d{1,2})/(?P<b7>\d{1,2})(?=,?\s(?:at\s|@\s?)?\d{1,2}(?::\d\d|\s?[ap]\.?m))"
    r"|\b(?P<d5>\d{1,2})\.(?P<m5>\d{1,2})\.(?P<y5>20\d\d)\b"
)
_WEEKDAY_BEFORE = re.compile(rf"\b({_WEEKDAY})\b\.?,?\s{{1,3}}(?:the\s|den\s|el\s)?$")
_RELATIVE = re.compile(
    rf"\b(?:(?P<next>next|nachsten|proximo)\s)?(?P<wd>{_FULL_WEEKDAY})\b|\b(?P<rel>today|tomorrow)\b"
)
# "Thursday the 7th", "Thursday in two weeks": not simply the next Thursday.
_NOT_JUST_NEXT = re.compile(
    r"\W{1,3}(?:the\s|den\s|el\s|dem\s)?\d{1,2}(?:st|nd|rd|th|\.)?(?![\d:])"
    r"(?!\s?(?:[-–—]|to\s|[ap]\.?\s?m\b|uhr|h\b))"
    r"|.{0,25}\bweeks?\b"
)
# "Monday to Friday, 9 AM - 5 PM" is opening hours, not an appointment.
_WEEKDAY_RANGE = re.compile(
    rf"\b(?:{_WEEKDAY})\s?(?:-|–|to|through|bis|a)\s?(?:{_WEEKDAY})\b", re.IGNORECASE
)

_CLOCK = r"(\d{1,2})(?:[:.](\d{2}))?(?:\s?([ap])\.?\s?m\b\.?|\s?(uhr)\b)?"
_TIME = re.compile(
    rf"(?<![\d:/.,$€-]){_CLOCK}(?:\s?(?:-|–|—|\bto\b|\buntil\b|\bbis\b)\s?{_CLOCK})?(?![\d/:%])"
)

# Name -> (zone, the abbreviation it must have on that day). "EDT" in January doesn't exist, so
# somebody made a mistake and we ask. CST, IST and BST mean several zones: not listed, so they ask.
_ABBREVIATIONS: dict[str, tuple[str, str | None]] = {
    "et": ("America/New_York", None),
    "est": ("America/New_York", "EST"),
    "edt": ("America/New_York", "EDT"),
    "ct": ("America/Chicago", None),
    "cdt": ("America/Chicago", "CDT"),
    "mt": ("America/Denver", None),
    "mst": ("America/Denver", "MST"),
    "mdt": ("America/Denver", "MDT"),
    "pt": ("America/Los_Angeles", None),
    "pst": ("America/Los_Angeles", "PST"),
    "pdt": ("America/Los_Angeles", "PDT"),
    "cet": ("Europe/Berlin", "CET"),
    "cest": ("Europe/Berlin", "CEST"),
    "mez": ("Europe/Berlin", "CET"),
    "mesz": ("Europe/Berlin", "CEST"),
}
_NAMED = {
    "eastern": "America/New_York",
    "mountain": "America/Denver",
    "pacific": "America/Los_Angeles",
}
_IANA = {name.lower(): name for name in available_timezones() if "/" in name}
_ZONE = re.compile(
    r"\s{0,3}[(\[]?(?:"
    r"(?P<utc>utc|gmt)(?:\s?(?P<sign>[+-])\s?(?P<oh>\d{1,2})(?::?(?P<om>\d{2}))?)?\b"
    r"|(?P<iana>[a-z]+/[a-z_]+(?:/[a-z_]+)?)"
    r"|(?P<european>central european (?:summer )?time)"
    r"|(?P<named>eastern|mountain|pacific)(?:\s(?:standard|daylight))?(?:\stime)?\b"
    r"|(?P<central>us central time|central (?:standard |daylight )?time)"
    rf"|(?P<abbr>{'|'.join(_ABBREVIATIONS)})\b)"
)
_ZONE_LINE = re.compile(r"\btime\s?zone\s{0,2}:")

_SCHEDULING = re.compile(
    r"\b(?:interview\w*|call|meeting|meet|scheduled|booked|confirmed|chat|speak|screen(?:ing)?"
    r"|gesprach|vorstellungsgesprach|termin|entrevista|llamada|reunion|cita)\b"
)
_DEADLINE = re.compile(
    r"\b(?:by|before|until|due|deadline|expir\w+|no later than|complete\w*|submit\w*|finish"
    r"|valid|respond|reply|accept|sign|bis|frist|spatestens|antes|hasta|plazo|vence|completa\w*)\b"
)
# Right before a date, these say the date is the deadline itself.
_DUE = re.compile(
    r"\b(?:by|before|until|due|deadline|expir\w+|no later than|bis|frist|spatestens|antes|hasta"
    r"|plazo|vence)\b[^.\n]{0,25}$"
)
_BOOK_BY = re.compile(
    r"\b(?:by|before|until|no later than|bis|spatestens)\s+(?:the\s|zum\s)?"
    rf"(?:(?:{_WEEKDAY}),?\s)?$"
)
_START_DATE = re.compile(r"\b(?:start date|first day|starting|start on|join us on|eintritt)\b")
# The company's own promise, not the user's deadline.
_THEIR_REPLY = re.compile(
    r"\b(?:get back|come back|hear back|hear from us|be in touch|contact you|let you know"
    r"|reach out|follow up with you|respond to you|melden uns|nos pondremos)\b"
)
_ONCE_STARTED = re.compile(r"\b(?:once|after|when) (?:you )?(?:start|begin|open|have started)")

_NUMBERS = {
    word: number
    for number, word in enumerate(
        ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"], start=1
    )
} | {"fourteen": 14, "sieben": 7, "siete": 7, "cinco": 5, "funf": 5, "zehn": 10, "diez": 10}
_WITHIN = re.compile(
    r"\b(?:within|in the next|over the next|have|expires? in|valid for|innerhalb(?: von)?"
    r"|in den nachsten|dentro de(?: los proximos)?|en los proximos)\s+(?:the next\s)?"
    rf"(?P<n>\d{{1,3}}|{'|'.join(_NUMBERS)})[\s-]{{1,3}}"
    r"(?P<work>business\s|working\s)?(?:calendar\s|full\s)?"
    r"(?P<unit>hours?|days?|weeks?|stunden|tagen?|werktagen?|wochen?|horas|dias|semanas?)\b"
    r"(?P<habiles>\s(?:habiles|laborables))?"
)
# "within 3 days of completion" starts later; "within 3 days of receiving this" starts now.
_FROM_LATER = re.compile(
    r"\s{1,3}(?:of|after|before|prior|from|nach|despues)\b"
    r"(?!\s+(?:the\s)?(?:receiv|receipt|this|today|now|erhalt))"
)

# Where the thread quoted under a reply starts.
_QUOTED = re.compile(
    r"^(?:>|(?:on|am|el)\s.{5,200}(?:wrote|schrieb.{0,80}|escribio):\s*$|_{10,}\s*$"
    r"|-{2,}\s?(?:original message|ursprungliche nachricht|mensaje original))",
    re.MULTILINE,
)
_SENTENCE_END = re.compile(r"\n\s*\n|(?<![AaPp]\.[Mm]\.)(?<=[.!?])\s+(?=[A-ZÄÖÜ¿¡])")


def _fold(text: str) -> str:
    """Lowercase without accents, every character still in its place (so positions match)."""
    folded = []
    for ch in text:
        base = unicodedata.normalize("NFKD", ch)[:1].lower()
        folded.append(base if len(base) == 1 else ch)
    return "".join(folded)


# --- Reading the pieces ---


def _make(year: int, month: int, day: int) -> date | None:
    try:
        return date(year, month, day)
    except ValueError:  # 31 February
        return None


def _without_year(month: int, day: int, received: date) -> date | None:
    """This year's, unless that was over a month ago: then the email means next year's."""
    this_year = _make(received.year, month, day)
    if this_year is not None and this_year >= received - timedelta(days=30):
        return this_year
    return _make(received.year + 1, month, day)


def _read_date(match: re.Match[str], text: str, received: date) -> _Day | None:
    groups = match.groupdict()
    start = match.start()
    before = _WEEKDAY_BEFORE.search(text[max(0, start - 20) : start])
    weekday = None
    if before is not None:
        start -= len(before.group())
        weekday = _WEEKDAYS[before.group(1)]

    a, b = (
        groups["a4"] or groups["a6"] or groups["a7"],
        groups["b4"] or groups["b6"] or groups["b7"],
    )
    options: list[date | None]
    if groups["y3"]:
        options = [_make(int(groups["y3"]), int(groups["m3"]), int(groups["d3"]))]
    elif groups["y5"]:
        options = [_make(int(groups["y5"]), int(groups["m5"]), int(groups["d5"]))]
    elif a and b:
        # Month first in the US, day first almost everywhere else.
        pairs = [(int(a), int(b)), (int(b), int(a))]
        if groups["y4"]:
            options = [_make(int(groups["y4"]), month, day) for month, day in pairs]
        else:
            options = [_without_year(month, day, received) for month, day in pairs]
    else:
        month = MONTHS[groups["mon1"] or groups["mon2"]]
        number = int(groups["d1"] or groups["d2"])
        written_year = groups["y1"] or groups["y2"]
        if written_year:
            options = [_make(int(written_year), month, number)]
        else:
            options = [_without_year(month, number, received)]

    real = list(dict.fromkeys(day for day in options if day is not None))
    if not real:
        return None
    # The weekday can tell March 4 from April 3. If it fits none, something is wrong: ask.
    fitting = [day for day in real if weekday is None or day.weekday() == weekday]
    return _Day(start, match.end(), day=(fitting or real)[0], unclear=len(fitting) != 1)


def _blank(text: str, spans: list[tuple[int, int]]) -> str:
    """The text with these parts replaced by NULs, so nothing reads them twice."""
    for start, end in spans:
        text = text[:start] + "\0" * (end - start) + text[end:]
    return text


def _read_days(text: str, received: date) -> tuple[list[_Day], str]:
    """Every day in the text, and the text without them."""
    days = [
        day
        for match in islice(_DATE.finditer(text), MAX_DATES)
        if (day := _read_date(match, text, received)) is not None
    ]
    rest = _blank(text, [(day.start, day.end) for day in days])
    rest = _blank(rest, [match.span() for match in _WEEKDAY_RANGE.finditer(rest)])
    relative = [
        _Day(
            match.start(),
            match.end(),
            weekday=_WEEKDAYS[match["wd"]] if match["wd"] else None,
            offset=("today", "tomorrow").index(match["rel"]) if match["rel"] else None,
            unclear=match["next"] is not None
            or _NOT_JUST_NEXT.match(text, match.end()) is not None,
        )
        for match in islice(_RELATIVE.finditer(rest), MAX_DATES)
    ]
    rest = _blank(rest, [(day.start, day.end) for day in relative])
    return sorted(days + relative, key=lambda day: day.start), rest


def _clock(hour: str, minute: str | None, half: str | None) -> time | None:
    h, m = int(hour), int(minute or 0)
    if half:
        if not 1 <= h <= 12:
            return None
        h = h % 12 + (12 if half == "p" else 0)
    return time(h, m) if h < 24 and m < 60 else None


def _zone_at(text: str, position: int) -> tuple[ZoneInfo | timedelta | None, str | None, int]:
    """(zone, the abbreviation it must have, where it ends) for a zone written right here."""
    match = _ZONE.match(text, position)
    if match is None:
        return None, None, position
    end = match.end()
    if match["utc"]:
        offset = timedelta(hours=int(match["oh"] or 0), minutes=int(match["om"] or 0))
        if offset > timedelta(hours=14):
            return None, None, position
        return (-offset if match["sign"] == "-" else offset), None, end
    if match["iana"]:
        name = _IANA.get(match["iana"])
        return (ZoneInfo(name), None, end) if name else (None, None, position)
    if match["european"]:
        return ZoneInfo("Europe/Berlin"), None, end
    if match["central"]:
        return ZoneInfo("America/Chicago"), None, end
    if match["named"]:
        return ZoneInfo(_NAMED[match["named"]]), None, end
    zone, expected = _ABBREVIATIONS[match["abbr"]]
    return ZoneInfo(zone), expected, end


@dataclass(frozen=True)
class _ZonedTime:
    time: _Time
    expected: str | None  # the abbreviation the zone must have on that day


def _read_times(rest: str) -> list[_ZonedTime]:
    line = _ZONE_LINE.search(rest)
    default, default_expected, _ = _zone_at(rest, line.end()) if line else (None, None, 0)
    times: list[_ZonedTime] = []
    for match in _TIME.finditer(rest):
        h1, m1, half1, uhr1, h2, m2, half2, uhr2 = match.groups()
        colon = ":" in match.group()
        # A bare number is only an hour next to "PM", "Uhr" or a colon.
        if not (half1 or half2 or uhr1 or uhr2 or colon):
            continue
        begins = _clock(h1, m1, half1 or half2)
        ends = _clock(h2, m2, half2) if h2 else None
        if begins is None:
            continue
        if ends is not None and half2 and not half1 and begins > ends:
            begins = _clock(h1, m1, "a") or begins  # "11-1 PM" starts in the morning
        zone, expected, end = _zone_at(rest, match.end())
        if zone is None and default is not None:
            zone, expected = default, default_expected
        times.append(_ZonedTime(_Time(match.start(), end, begins, ends, zone), expected))
        if len(times) == MAX_TIMES:
            break
    return times


# "3 PM on January 6": the time belongs to the day after it, not to the one before.
_ON_NEXT = re.compile(r"\s{0,3}[)\],]?\s{0,3}(?:on|am|el)\s{1,3}(?:the\s)?$")


def _day_of(moment: _Time, days: list[_Day], rest: str) -> int | None:
    """Which day a time belongs to, as an index into `days`."""
    after = next((i for i, day in enumerate(days) if day.start >= moment.end), None)
    if after is not None and _ON_NEXT.fullmatch(rest[moment.end : days[after].start]):
        return after
    before = next((i for i in reversed(range(len(days))) if days[i].end <= moment.start), None)
    if before is not None and moment.start - days[before].end <= TIME_AFTER:
        return before
    if after is not None and days[after].start - moment.end <= TIME_BEFORE:
        return after
    return None


def _in_utc(day: date, at: time, zone: ZoneInfo | timedelta) -> datetime:
    if isinstance(zone, timedelta):
        return datetime.combine(day, at, tzinfo=UTC) - zone
    return datetime.combine(day, at, tzinfo=zone).astimezone(UTC)


def _resolve(day: _Day, received: datetime, zone: ZoneInfo | timedelta | None) -> tuple[date, bool]:
    """(the day, whether it is unclear). A weekday depends on what day it was over there."""
    if day.day is not None:
        return day.day, day.unclear
    if isinstance(zone, timedelta):
        today = (received.astimezone(UTC) + zone).date()
    elif zone is not None:
        today = received.astimezone(zone).date()
    else:
        # Not astimezone(None): that means the server's own zone, not the user's.
        today = received.date()
    if day.offset is not None:
        return today + timedelta(days=day.offset), day.unclear
    assert day.weekday is not None
    ahead = (day.weekday - today.weekday()) % 7
    return today + timedelta(days=ahead), day.unclear or ahead == 0


def _read_one(day: _Day, moment: _ZonedTime | None, received: datetime, quote: str) -> FoundDate:
    zone = moment.time.zone if moment else None
    when, unclear = _resolve(day, received, zone)
    if moment is None:
        doubt = None
        if unclear or day.day is None:
            doubt = DateDoubt.UNCLEAR_DAY
        elif when < received.date() - timedelta(days=1):
            doubt = DateDoubt.PAST
        return FoundDate(when, quote, doubt=doubt)

    begins, ends = moment.time.begins, moment.time.ends
    starts_at = _in_utc(when, begins, zone) if zone is not None else None
    if starts_at is not None and moment.expected and isinstance(zone, ZoneInfo):
        there = starts_at.astimezone(zone)
        if there.tzname() != moment.expected:
            starts_at = None
    if starts_at is None:
        doubt = DateDoubt.UNCLEAR_DAY if unclear else DateDoubt.NO_TIME_ZONE
        return FoundDate(when, quote, local_time=begins, doubt=doubt)
    assert zone is not None
    ends_at = _in_utc(when, ends, zone) if ends and ends > begins else None
    doubt = None
    if unclear:
        doubt = DateDoubt.UNCLEAR_DAY
    elif starts_at < received:
        doubt = DateDoubt.PAST
    return FoundDate(when, quote, starts_at=starts_at, ends_at=ends_at, doubt=doubt)


# --- Deciding which ones count ---


def _quote(text: str, start: int, end: int, floor: int = 0) -> str:
    """The words from start to end, with a little before them, starting at a whole word.

    Never from before `floor`: where the previous date ended.
    """
    begin = max(floor, start - 50)
    if begin > floor:
        space = text.find(" ", begin, start)
        begin = space + 1 if space != -1 else start
    return " ".join(text[begin:end].split())[:MAX_QUOTE]


def _add_days(start: datetime, days: int, *, working: bool) -> datetime:
    if not working:
        return start + timedelta(days=days)
    while days > 0:
        start += timedelta(days=1)
        days -= start.weekday() < 5
    return start


def _countdowns(text: str, original: str, received: datetime) -> list[FoundDate]:
    """ "within 7 days", counted from when the email arrived."""
    found: list[FoundDate] = []
    for match in _WITHIN.finditer(text):
        sentence = _sentence(original, text, match.start())
        if (
            _FROM_LATER.match(text, match.end())
            or _THEIR_REPLY.search(sentence)
            or _ONCE_STARTED.search(sentence)
        ):
            continue
        number = _NUMBERS.get(match["n"]) or int(match["n"])
        unit = match["unit"]
        if unit.startswith(("hour", "stunde", "hora")):
            if number < 24:
                continue  # "you have 3 hours to complete it" is how long the test takes
            # Counted in UTC: 48 hours are not two days when the clocks change in between.
            due = received.astimezone(UTC) + timedelta(hours=number)
            due = due.astimezone(received.tzinfo)
        elif unit.startswith(("week", "woche", "semana")):
            due = received + timedelta(weeks=number)
        else:
            working = bool(match["work"] or match["habiles"] or unit.startswith("werk"))
            due = _add_days(received, number, working=working)
        if received < due <= received + MAX_DEADLINE:
            quote = _quote(original, match.start(), match.end())
            found.append(FoundDate(due.date(), quote, starts_at=due))
    return found


def _sentence(original: str, text: str, position: int) -> str:
    """The sentence around a position. Capitals show where one starts, so the original splits."""
    window = max(0, position - 400)
    start = window
    for end in _SENTENCE_END.finditer(original, window, position + 400):
        if end.start() >= position:
            return text[start : end.start()]
        start = end.end()
    return text[start : position + 400]


def _distinct(found: list[FoundDate]) -> list[FoundDate]:
    """Each moment once: "2 PM ET / 11 AM PT", or the same day with and without its time."""
    exact: dict[datetime, FoundDate] = {}
    for item in found:
        if item.starts_at is not None:
            exact.setdefault(item.starts_at, item)
    result = list(exact.values())
    known_days = {item.day for item in result}
    written: dict[tuple[date, time], FoundDate] = {}
    for item in found:
        if item.local_time is not None and item.day not in known_days:
            written.setdefault((item.day, item.local_time), item)
    result += written.values()
    known_days |= {item.day for item in result}
    for item in found:
        if item.starts_at is None and item.local_time is None and item.day not in known_days:
            known_days.add(item.day)
            result.append(item)
    return sorted(result, key=lambda item: (item.day, item.starts_at or _sort_time(item)))


def _sort_time(item: FoundDate) -> datetime:
    """A sort time for a date that isn't exact: its time as if it were UTC."""
    return datetime.combine(item.day, item.local_time or time(0), tzinfo=UTC)


def find_dates(
    text: str, received_at: datetime, kind: CalendarEventKind, home: tzinfo = UTC
) -> list[FoundDate]:
    """The interview times (or the deadlines, for a test or an offer) in an email's text.

    `home` is the user's time zone: "tomorrow" is the day after the one they got the email on.
    """
    received = received_at.astimezone(home)
    original = text[:MAX_TEXT]
    folded = _fold(original)
    quoted = _QUOTED.search(folded)
    if quoted is not None:
        original, folded = original[: quoted.start()], folded[: quoted.start()]

    days, rest = _read_days(folded, received.date())
    by_day: dict[int, list[_ZonedTime]] = {}
    for moment in _read_times(rest):
        index = _day_of(moment.time, days, rest)
        if index is not None:
            by_day.setdefault(index, []).append(moment)

    interview = kind == CalendarEventKind.INTERVIEW
    found: list[FoundDate] = []
    due: list[FoundDate] = []
    read_until = 0
    for index, day in enumerate(days):
        moments: list[_ZonedTime | None] = [*by_day.get(index, [])] or [None]
        sentence = _sentence(original, folded, day.start)
        before = folded[max(0, day.start - 60) : day.start]
        if interview:
            if _BOOK_BY.search(before):
                continue  # "book a time by January 4" is not the interview
            if moments == [None] and (day.day is None or not _SCHEDULING.search(sentence)):
                continue
        elif not _DEADLINE.search(sentence) or _START_DATE.search(sentence):
            continue
        for when in moments:
            clock = when.time if when else None
            start = min(day.start, clock.start) if clock else day.start
            end = max(day.end, clock.end) if clock else day.end
            item = _read_one(
                day, when, received, _quote(original, start, end, min(read_until, start))
            )
            read_until = end
            if when is None and item.doubt == DateDoubt.PAST:
                continue  # "thanks for applying on December 1"
            found.append(item)
            if _DUE.search(before):
                due.append(item)

    if not interview:
        # "Open from January 3, due by January 10": the one with the deadline word wins.
        found = due or found
        for countdown in _countdowns(folded, original, received):
            # "within 7 days (by December 29)" is one deadline, and the written date is exact.
            if all(abs((item.day - countdown.day).days) > 1 for item in found):
                found.append(countdown)

    found = _distinct(found)
    ahead = [item for item in found if item.doubt != DateDoubt.PAST]
    found = (ahead or found)[:MAX_FOUND]
    if len(found) > 1:
        found = [replace(item, doubt=DateDoubt.SEVERAL) for item in found]
    return found

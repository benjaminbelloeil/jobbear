"""Reading .ics invites (integrations.invites). They come from strangers: nothing may crash."""

import time
from datetime import UTC, date, datetime
from datetime import time as clock

import pytest

from app.integrations.invites import MAX_EVENTS_PER_FILE, Invite, read_invite_file


def ics(*lines: str, method: str = "REQUEST", before: str = "") -> str:
    event = "\r\n".join(lines)
    return (
        f"BEGIN:VCALENDAR\r\nVERSION:2.0\r\nMETHOD:{method}\r\n{before}"
        f"BEGIN:VEVENT\r\nUID:abc@acme.com\r\n{event}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
    )


def one(text: str) -> Invite:
    (invite,) = read_invite_file(text)
    return invite


def test_a_google_style_invite_in_utc() -> None:
    invite = one(
        ics(
            "SUMMARY:Technical screen",
            "SEQUENCE:2",
            "DTSTART:20270105T190000Z",
            "DTEND:20270105T194500Z",
        )
    )
    assert invite.starts_at == datetime(2027, 1, 5, 19, 0, tzinfo=UTC)
    assert invite.ends_at == datetime(2027, 1, 5, 19, 45, tzinfo=UTC)
    assert (invite.uid, invite.sequence, invite.title) == ("abc@acme.com", 2, "Technical screen")
    assert invite.cancelled is False


@pytest.mark.parametrize("zone", ["America/New_York", "Eastern Standard Time"])
def test_named_zones_including_outlooks_own(zone: str) -> None:
    invite = one(ics(f'DTSTART;TZID="{zone}":20270105T140000', "DURATION:PT30M"))
    assert invite.starts_at == datetime(2027, 1, 5, 19, 0, tzinfo=UTC)
    assert invite.ends_at == datetime(2027, 1, 5, 19, 30, tzinfo=UTC)
    assert invite.day == date(2027, 1, 5)


@pytest.mark.parametrize(
    "start", ["DTSTART;TZID=Acme HQ:20270105T140000", "DTSTART:20270105T140000"]
)
def test_a_time_without_a_known_zone_keeps_only_what_was_written(start: str) -> None:
    invite = one(ics(start))
    assert invite.starts_at is None
    assert (invite.day, invite.local_time) == (date(2027, 1, 5), clock(14, 0))


def test_an_all_day_event_is_a_plain_day() -> None:
    invite = one(ics("DTSTART;VALUE=DATE:20270105"))
    assert (invite.day, invite.starts_at, invite.local_time) == (date(2027, 1, 5), None, None)


def test_cancellations_by_method_or_status() -> None:
    assert one(ics("DTSTART:20270105T190000Z", method="CANCEL")).cancelled
    assert one(ics("DTSTART:20270105T190000Z", "STATUS:CANCELLED")).cancelled


def test_an_answer_to_an_invite_is_not_an_event() -> None:
    assert read_invite_file(ics("DTSTART:20270105T190000Z", method="REPLY")) == []


def test_a_repeating_event_is_only_its_first_date() -> None:
    invite = one(ics("DTSTART:20270105T190000Z", "RRULE:FREQ=SECONDLY;COUNT=999999999"))
    assert invite.starts_at == datetime(2027, 1, 5, 19, 0, tzinfo=UTC)


@pytest.mark.parametrize(
    "begin", ["BEGIN:VTIMEZONE", "BEGIN:VTIM\r\n EZONE", "begin;X=1:vtimezone"]
)
def test_a_time_zone_that_repeats_every_second_does_not_hang(begin: str) -> None:
    zone = (
        f"{begin}\r\nTZID:Evil\r\nBEGIN:STANDARD\r\nDTSTART:19700101T000000\r\n"
        "TZOFFSETFROM:+0000\r\nTZOFFSETTO:+0100\r\nRRULE:FREQ=SECONDLY\r\nEND:STANDARD\r\n"
        "END:VTIMEZONE\r\n"
    )
    started = time.monotonic()
    invite = one(ics("DTSTART;TZID=Evil:20270105T140000", before=zone))
    assert time.monotonic() - started < 1
    assert invite.starts_at is None


@pytest.mark.parametrize(
    "text",
    [
        "",
        "not a calendar",
        "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\n",
        ics("DTSTART:banana"),
        ics("SUMMARY:no date"),
        ics("DTSTART:99991231T235959Z"),
        ics("DTSTART:00010101T000000Z"),
        "BEGIN:VEVENT\r\n" * 5000,
        "BEGIN:VTIMEZONE\r\n" * 5000,
    ],
)
def test_broken_files_give_nothing(text: str) -> None:
    assert read_invite_file(text) == []


def test_only_so_many_events_per_file() -> None:
    event = "BEGIN:VEVENT\r\nUID:{0}\r\nDTSTART:20270105T190000Z\r\nEND:VEVENT\r\n"
    text = "BEGIN:VCALENDAR\r\n" + "".join(event.format(i) for i in range(500)) + "END:VCALENDAR"
    assert len(read_invite_file(text)) == MAX_EVENTS_PER_FILE


def test_long_or_unstorable_text_is_cut_and_cleaned() -> None:
    invite = one(ics("SUMMARY:Call\x00 me" + "x" * 5000, "DTSTART:20270105T190000Z"))
    assert invite.title is not None and invite.title.startswith("Call me")
    assert len(invite.title) == 300


def test_an_end_before_the_start_is_dropped() -> None:
    assert one(ics("DTSTART:20270105T190000Z", "DTEND:20270105T180000Z")).ends_at is None


def test_web_links_only() -> None:
    invite = one(
        ics(
            "DTSTART:20270105T190000Z",
            "LOCATION:https://zoom.us/j/123",
            "URL:javascript:alert(1)",
            "DESCRIPTION:Join file:///etc/passwd or https://acme.com/prep",
        )
    )
    assert invite.links == ["https://zoom.us/j/123", "https://acme.com/prep"]

"""Reading interview times and deadlines from an email's text (integrations.text_dates)."""

import time as timer
from datetime import UTC, date, datetime, time

import pytest

from app.integrations.text_dates import FoundDate, find_dates
from app.models import CalendarEventKind, DateDoubt

# A Tuesday, 15:00 in New York and 21:00 in Zurich.
RECEIVED = datetime(2026, 12, 22, 20, 0, tzinfo=UTC)
INTERVIEW = CalendarEventKind.INTERVIEW
ASSESSMENT = CalendarEventKind.ASSESSMENT
DECISION = CalendarEventKind.DECISION


def one(text: str, kind: CalendarEventKind = INTERVIEW) -> FoundDate:
    (found,) = find_dates(text, RECEIVED, kind)
    return found


@pytest.mark.parametrize(
    "text",
    [
        "Your interview is on Tuesday, January 5, 2027 at 2:00 PM ET.",
        "Your interview is confirmed.\n\nDate: Tuesday, January 5\nTime: 2:00 p.m. - 2:45 p.m. EST",
        "We would like to speak on 5 January 2027, 14:00 (America/New_York).",
        "Interview: 2027-01-05 19:00 UTC",
        "Call on Jan 5th at 2pm Eastern Time",
        "Interview on January 5 at 2:00 PM ET / 11:00 AM PT",
        "Ihr Interview findet am 5. Januar 2027 um 20:00 Uhr MEZ statt.",
        "Tu entrevista es el 5 de enero de 2027 a las 20:00 CET.",
        "We can meet from 2-3 PM ET on January 5, 2027.",
    ],
)
def test_a_day_a_time_and_a_zone_are_exact(text: str) -> None:
    found = one(text)
    assert found.starts_at == datetime(2027, 1, 5, 19, 0, tzinfo=UTC)
    assert found.doubt is None


@pytest.mark.parametrize(
    "zone",
    ["", " CST", " IST", " EDT", " your local time"],  # EDT doesn't exist in January
)
def test_no_clear_zone_keeps_the_time_as_written_and_asks(zone: str) -> None:
    found = one(f"Your interview is on January 5, 2027 at 2:00 PM{zone}.")
    assert (found.day, found.local_time) == (date(2027, 1, 5), time(14, 0))
    assert found.starts_at is None
    assert found.doubt == DateDoubt.NO_TIME_ZONE


def test_the_end_of_a_range_is_kept() -> None:
    found = one("Interview on January 5, 2027, 2:00 PM - 2:45 PM ET")
    assert found.ends_at == datetime(2027, 1, 5, 19, 45, tzinfo=UTC)


def test_an_interview_day_without_a_time() -> None:
    found = one("Your interview is scheduled for January 5, 2027.")
    assert (found.day, found.starts_at, found.local_time) == (date(2027, 1, 5), None, None)
    assert found.doubt is None


def test_a_weekday_needs_a_zone_to_be_a_day() -> None:
    sure = one("Can we talk on Thursday at 2 PM ET?")
    assert sure.starts_at == datetime(2026, 12, 24, 19, 0, tzinfo=UTC)
    assert sure.doubt is None
    unsure = one("Can we talk on Thursday at 2 PM?")
    assert (unsure.day, unsure.local_time) == (date(2026, 12, 24), time(14, 0))
    assert unsure.doubt == DateDoubt.NO_TIME_ZONE


@pytest.mark.parametrize(
    "text",
    [
        "Can we talk next Thursday at 2 PM ET?",  # this week's or the week after?
        "Can we talk on Tuesday at 2 PM ET?",  # it is Tuesday: today or in a week?
        "Interview on 03/04/2027 at 2 PM ET",  # March or April?
        "Interview on Monday, January 5, 2027 at 2 PM ET",  # January 5 is a Tuesday
        "Can we talk Thursday 1/7 at 2 PM ET?",  # January 7 and July 1 are both Thursdays
        "Can we talk Thursday the 7th at 2 PM ET?",  # not this Thursday
        "Can we talk Thursday in two weeks, 2 PM ET?",
    ],
)
def test_a_day_that_can_mean_two_things_asks(text: str) -> None:
    assert one(text).doubt == DateDoubt.UNCLEAR_DAY


@pytest.mark.parametrize("written", ["13/01/2027", "01/13/2027", "13.01.2027"])
def test_numbers_that_can_only_be_one_day(written: str) -> None:
    found = one(f"Interview on {written} at 2 PM ET")
    assert (found.day, found.doubt) == (date(2027, 1, 13), None)


def test_a_weekday_settles_numbers_that_could_be_two_days() -> None:
    # March 4 is a Thursday in 2027, and April 3 a Saturday.
    for written in ("Thursday 3/4", "Thursday, 03/04/2027"):
        found = one(f"Interview {written} at 2 PM ET")
        assert (found.day, found.doubt) == (date(2027, 3, 4), None)


def test_round_the_clock_is_not_a_date() -> None:
    assert find_dates("Call our support 24/7 for help.", RECEIVED, INTERVIEW) == []


def test_a_missing_year_is_the_next_time_that_day_comes() -> None:
    assert one("Interview on January 5 at 2 PM ET").day == date(2027, 1, 5)
    assert one("Interview on December 28 at 2 PM ET").day == date(2026, 12, 28)


def test_a_date_already_past_asks() -> None:
    assert one("Interview on December 1, 2026 at 2 PM ET").doubt == DateDoubt.PAST


def test_several_offered_times_all_ask() -> None:
    found = find_dates(
        "Which works for an interview?\n- January 5 at 2 PM ET\n- January 6 at 10 AM ET\n",
        RECEIVED,
        INTERVIEW,
    )
    assert [f.day.day for f in found] == [5, 6]
    assert {f.doubt for f in found} == {DateDoubt.SEVERAL}


@pytest.mark.parametrize(
    ("text", "due"),
    [
        ("Please complete the test within 7 days.", datetime(2026, 12, 29, 20, 0, tzinfo=UTC)),
        ("You have seven days to finish it.", datetime(2026, 12, 29, 20, 0, tzinfo=UTC)),
        ("Complete it in the next 48 hours.", datetime(2026, 12, 24, 20, 0, tzinfo=UTC)),
        ("Submit within 1 week of receiving this.", datetime(2026, 12, 29, 20, 0, tzinfo=UTC)),
        ("Finish within 5 business days.", datetime(2026, 12, 29, 20, 0, tzinfo=UTC)),
        ("Bitte innerhalb von 7 Tagen lösen.", datetime(2026, 12, 29, 20, 0, tzinfo=UTC)),
        ("Complétala dentro de 7 días.", datetime(2026, 12, 29, 20, 0, tzinfo=UTC)),
    ],
)
def test_a_deadline_counts_from_when_the_email_arrived(text: str, due: datetime) -> None:
    found = one(text, ASSESSMENT)
    assert (found.starts_at, found.doubt) == (due, None)


@pytest.mark.parametrize(
    "text",
    [
        "We will get back to you within 5 business days.",
        "You'll hear back from us within 7 days.",
        "The test takes 90 minutes.",
        "Results arrive within 3 days of completion.",
        "We were founded on January 5, 2010.",
        "",
    ],
)
def test_other_dates_in_a_test_invite_are_not_deadlines(text: str) -> None:
    assert find_dates(text, RECEIVED, ASSESSMENT) == []


def test_a_written_deadline() -> None:
    day = one("Please submit it by January 5, 2027.", ASSESSMENT)
    assert (day.day, day.starts_at, day.doubt) == (date(2027, 1, 5), None, None)
    exact = one("The deadline is January 5, 2027 at 11:59 PM PT.", ASSESSMENT)
    assert exact.starts_at == datetime(2027, 1, 6, 7, 59, tzinfo=UTC)


def test_an_offer_deadline_but_not_the_start_date() -> None:
    text = "Your start date is February 1, 2027. This offer expires on January 5, 2027."
    assert one(text, DECISION).day == date(2027, 1, 5)


def test_days_without_a_time_need_scheduling_words() -> None:
    assert find_dates("Our office is closed on December 25.", RECEIVED, INTERVIEW) == []


def test_the_quoted_thread_below_a_reply_is_ignored() -> None:
    text = (
        "Confirmed: January 5, 2027 at 2 PM ET.\n\n"
        "On Tue, Dec 22, 2026 at 3:14 PM Sam Keller <sam@example.com> wrote:\n"
        "> How about an interview on January 8, 2027 at 9 AM ET?\n"
    )
    assert one(text).day == date(2027, 1, 5)


def test_the_words_that_were_read_are_kept() -> None:
    assert "January 5, 2027 at 2 PM ET" in one("Interview on January 5, 2027 at 2 PM ET").quote


@pytest.mark.parametrize(
    "text",
    [
        "January 5 " * 3000,
        "Interview " + "1" * 10_000,
        "On " + "a " * 5000,
        "within " * 3000,
        "Interview on February 31 at 2 PM ET",
        "Interview on January 5 at 99:99",
    ],
)
def test_strange_text_is_quick_and_harmless(text: str) -> None:
    started = timer.monotonic()
    find_dates(text, RECEIVED, INTERVIEW)
    find_dates(text, RECEIVED, ASSESSMENT)
    assert timer.monotonic() - started < 1

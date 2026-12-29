"""The calendar: interviews and deadlines from emails, and when to follow up.

Where a date comes from, best first:
    1. A calendar invite in the email. Its events were read at intake (integrations.invites).
    2. Without one, the email's text (integrations.text_dates), if the email is an interview, a
       test, an offer, or says the application isn't finished.
    3. Follow-ups, from the last activity or the user's last follow-up, and applications to
       finish that have no deadline (on today, until they are finished). Worked out on every
       read, never stored.

add_dates() runs once an email belongs to an application: in the sync, or when the user links it
in the Inbox. What is sure goes on the calendar; what isn't waits as a question (state ASK).

Who may write on the calendar: a date from a sender we don't know (email_applications.known_sender)
is always a question. The same goes for changes. A reschedule or cancellation changes an event by
itself only when it has the event's own id, is about the same application, and comes from a known
sender. From anyone else it becomes a second row (`replaces_id`), and the event stays as it was
until the user agrees. Without that, anyone who can guess an id could cancel your interview.
"""

import logging
from datetime import date, datetime, timedelta
from typing import Literal

from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session, joinedload

from app.integrations.invites import Invite
from app.integrations.text_dates import FoundDate, find_dates
from app.models import (
    Application,
    ApplicationStatus,
    CalendarEvent,
    CalendarEventKind,
    CalendarEventState,
    DateDoubt,
    Email,
    EmailClassification,
    NextAction,
)
from app.models.preferences import Preferences
from app.schemas.calendar import CalendarItem, CalendarQuestion, CalendarRead, CurrentTime
from app.services.email_applications import is_unfinished, known_sender
from app.services.email_links import event_link
from app.services.user_settings import FOLLOW_UP_AFTER_DAYS, user_zone

logger = logging.getLogger(__name__)

KIND_BY_LABEL = {
    EmailClassification.INTERVIEW_INVITE: CalendarEventKind.INTERVIEW,
    EmailClassification.OA_INVITE: CalendarEventKind.ASSESSMENT,
    EmailClassification.OFFER: CalendarEventKind.DECISION,
}
# What the user said the email means, when they decided in the Inbox.
KIND_BY_STATUS = {
    ApplicationStatus.INTERVIEWING: CalendarEventKind.INTERVIEW,
    ApplicationStatus.OA: CalendarEventKind.ASSESSMENT,
    ApplicationStatus.OFFER: CalendarEventKind.DECISION,
}
# What was still to come no longer happens once an application ends like this.
ENDED = (ApplicationStatus.REJECTED, ApplicationStatus.WITHDRAWN)
# A question about a day that is gone is only worth asking while the email is recent.
ASK_ABOUT_PAST = timedelta(days=14)


class EventNotFoundError(Exception):
    def __init__(self, event_id: int) -> None:
        super().__init__(f"Calendar event with id '{event_id}' not found.")


class TimeNeededError(Exception):
    """The email's time has no time zone, so confirming it has to say the exact moment."""

    def __init__(self) -> None:
        super().__init__("This time has no time zone. Send starts_at with one.")


# --- Writing: from an email to the calendar ---


def add_dates(db: Session, email: Email, said: ApplicationStatus | None = None) -> None:
    """Put what this email schedules on its application's calendar. Not committed here.

    `said` is the status the user chose for this email, which beats the AI's label. Does nothing
    for an email without an application, or one that was already read.

    Never raises: a date that can't be read must not stop the email from being sorted. The
    savepoint undoes only the calendar rows.
    """
    try:
        with db.begin_nested():
            _add_dates(db, email, said)
    except Exception as error:
        # Only the kind of error: a database error's message quotes the row, email text included.
        logger.error("Dates of email %s not read: %s", email.id, type(error).__name__)


def _add_dates(db: Session, email: Email, said: ApplicationStatus | None) -> None:
    application = email.application
    if application is None:
        return
    if db.scalar(select(CalendarEvent.id).where(CalendarEvent.email_id == email.id).limit(1)):
        return
    kind = KIND_BY_STATUS.get(said) if said else None
    if kind is None and email.classification is not None:
        kind = KIND_BY_LABEL.get(email.classification)
    if kind is None and is_unfinished(email):
        kind = CalendarEventKind.APPLICATION
    known = known_sender(email, application)

    if email.invites:
        # An invite is something to attend, even in an offer email ("let's talk it through").
        test = kind == CalendarEventKind.ASSESSMENT
        invite_kind = CalendarEventKind.ASSESSMENT if test else CalendarEventKind.INTERVIEW
        for raw in email.invites:
            _add_invite(db, email, Invite.model_validate(raw), invite_kind, known=known)
    elif kind is not None:
        _add_from_text(db, email, kind, known=known)


def _state(doubt: DateDoubt | None) -> CalendarEventState:
    return CalendarEventState.ASK if doubt else CalendarEventState.ON_CALENDAR


def _on_day(db: Session, email: Email, kind: CalendarEventKind, day: date) -> list[CalendarEvent]:
    """The application's events of this kind on this day, from any of its emails."""
    return list(
        db.scalars(
            select(CalendarEvent)
            .join(Email, Email.id == CalendarEvent.email_id)
            .where(
                Email.application_id == email.application_id,
                CalendarEvent.kind == kind,
                CalendarEvent.day == day,
                CalendarEvent.state != CalendarEventState.CANCELLED,
                CalendarEvent.replaces_id.is_(None),
            )
        )
    )


def _add_from_text(db: Session, email: Email, kind: CalendarEventKind, *, known: bool) -> None:
    found = find_dates(email.body_text or "", email.received_at, kind, user_zone(db, email.user_id))
    # Look before adding: two times offered on one day are two events, not a repeat.
    before = {item.day: _on_day(db, email, kind, item.day) for item in found}
    for item in found:
        doubt = item.doubt if known else DateDoubt.UNKNOWN_SENDER
        moved: CalendarEvent | None = None
        if same_day := before[item.day]:
            if not _is_other_time(item, same_day, kind):
                continue
            # Never moved by itself: "arrive at 1:45" looks just like a new time.
            doubt = doubt or DateDoubt.DIFFERENT_TIME
            planned = [e for e in same_day if e.state == CalendarEventState.ON_CALENDAR]
            if len(planned) == 1 and sum(other.day == item.day for other in found) == 1:
                moved = planned[0]
                _drop_proposals(db, moved)
        db.add(
            CalendarEvent(
                user_id=email.user_id,
                email_id=email.id,
                kind=kind,
                state=_state(doubt),
                doubt=doubt,
                title=moved.title if moved else None,
                day=item.day,
                starts_at=item.starts_at,
                ends_at=item.ends_at,
                local_time=item.local_time,
                quote=item.quote,
                ics_sequence=moved.ics_sequence if moved else 0,
                replaces_id=moved.id if moved else None,
            )
        )


def _is_other_time(item: FoundDate, same_day: list[CalendarEvent], kind: CalendarEventKind) -> bool:
    """Whether the text gives an interview another time than the calendar has for that day.

    If not, it is a reminder, or the invite came first. A time without a zone can't be compared,
    and a deadline is worded in many ways ("in 5 days"), so those count as reminders too.
    """
    return (
        kind == CalendarEventKind.INTERVIEW
        and item.starts_at is not None
        and all(event.starts_at != item.starts_at for event in same_day)
    )


def _add_invite(
    db: Session, email: Email, invite: Invite, kind: CalendarEventKind, *, known: bool
) -> None:
    event = None
    if invite.uid is not None:
        event = db.scalar(
            select(CalendarEvent)
            .where(
                CalendarEvent.user_id == email.user_id,
                CalendarEvent.ics_uid == invite.uid,
                CalendarEvent.replaces_id.is_(None),
            )
            .with_for_update()
        )
    doubt: DateDoubt | None = None
    if not known:
        doubt = DateDoubt.UNKNOWN_SENDER
    elif invite.local_time is not None:
        doubt = DateDoubt.NO_TIME_ZONE
    elif invite.starts_at is not None and invite.starts_at < email.received_at:
        doubt = DateDoubt.PAST

    if event is None:
        if invite.cancelled:
            return  # calls off something that never was on the calendar
        # What an earlier email's text said goes: the invite is exact. Never for a stranger's
        # invite, or anyone could take a real interview off the calendar by naming its day.
        for same in _on_day(db, email, kind, invite.day) if known else []:
            if same.ics_uid is None and same.email_id != email.id:
                db.delete(same)
        event = CalendarEvent(user_id=email.user_id, ics_uid=invite.uid, kind=kind)
        _write(event, email, invite, doubt)
        db.add(event)
        db.flush()  # the next invite in this email may be about the same event
        return

    if event.state == CalendarEventState.DISMISSED or invite.sequence < event.ics_sequence:
        return
    if known and event.email.application_id == email.application_id:
        _write(event, email, invite, doubt)
        _drop_proposals(db, event)
        return

    called_off = event.state == CalendarEventState.CANCELLED
    same_time = (invite.day, invite.starts_at, invite.local_time) == (
        event.day,
        event.starts_at,
        event.local_time,
    )
    if invite.cancelled == called_off and (called_off or same_time):
        return  # nothing would change
    # One open question per event, the latest: a flood of fake updates stays one question.
    _drop_proposals(db, event)
    proposal = CalendarEvent(
        user_id=email.user_id, ics_uid=invite.uid, kind=event.kind, replaces_id=event.id
    )
    _write(proposal, email, invite, DateDoubt.UNKNOWN_SENDER)
    proposal.state = CalendarEventState.ASK
    proposal.cancels = invite.cancelled
    db.add(proposal)
    db.flush()


def _drop_proposals(db: Session, event: CalendarEvent) -> None:
    db.execute(delete(CalendarEvent).where(CalendarEvent.replaces_id == event.id))


def _write(event: CalendarEvent, email: Email, invite: Invite, doubt: DateDoubt | None) -> None:
    """Make the event say what the invite says."""
    event.email_id = email.id
    event.ics_sequence = invite.sequence
    if invite.title or event.title is None:
        event.title = invite.title
    if invite.cancelled:
        event.state, event.doubt = CalendarEventState.CANCELLED, None
        if event.id is not None:
            return  # keep the time it had: a cancellation may leave it out or change it
    else:
        event.state, event.doubt = _state(doubt), doubt
    event.day = invite.day
    event.starts_at = invite.starts_at
    event.ends_at = invite.ends_at
    event.local_time = invite.local_time


# --- Reading ---


def read_calendar(db: Session, user_id: int, now: datetime) -> CalendarRead:
    """Everything on the user's calendar, soonest first, and the questions above it."""
    rows = db.scalars(
        select(CalendarEvent)
        .join(CalendarEvent.email)
        .join(Email.application)
        .where(
            CalendarEvent.user_id == user_id,
            CalendarEvent.state.in_((CalendarEventState.ON_CALENDAR, CalendarEventState.ASK)),
        )
        .options(
            joinedload(CalendarEvent.email)
            .joinedload(Email.application)
            .joinedload(Application.company),
            joinedload(CalendarEvent.replaces),
        )
        .order_by(CalendarEvent.day, CalendarEvent.starts_at, CalendarEvent.id)
    )
    today = now.date()
    # Its own day, not UTC's: in the evening in America, UTC is already on tomorrow.
    user_today = now.astimezone(user_zone(db, user_id)).date()
    events: list[CalendarItem] = []
    questions: list[CalendarQuestion] = []
    for row in rows:
        application = row.email.application
        assert application is not None  # the join leaves out emails without one
        if application.status in ENDED and row.day >= today:
            continue
        to_finish = application.next_action == NextAction.FINISH_APPLICATION
        if row.kind == CalendarEventKind.APPLICATION and not to_finish:
            continue
        # A test already done has no deadline any more. Past ones stay, as a record.
        test_done = (
            application.status == ApplicationStatus.OA
            and application.next_action == NextAction.WAITING
        )
        if row.kind == CalendarEventKind.ASSESSMENT and test_done and row.day >= user_today:
            continue
        if row.state == CalendarEventState.ON_CALENDAR:
            events.append(_item(row, application))
        # A day earlier than today in UTC can still be today in the user's zone.
        elif row.day >= today - timedelta(days=1) or row.email.received_at >= now - ASK_ABOUT_PAST:
            questions.append(_question(row, application))
    dated = {
        event.application_id
        for event in events
        if event.kind == "APPLICATION" and event.day >= user_today
    }
    events += [
        item for item in _to_finish(db, user_id, user_today) if item.application_id not in dated
    ]
    events += _follow_ups(db, user_id)
    events.sort(key=lambda event: event.day)
    return CalendarRead(events=events, questions=questions)


def _item(row: CalendarEvent, application: Application) -> CalendarItem:
    return CalendarItem(
        id=row.id,
        kind=row.kind.value,
        title=row.title,
        application_id=application.id,
        company=application.company.name,
        position=application.position,
        day=row.day,
        starts_at=row.starts_at,
        ends_at=row.ends_at,
        link=event_link(row.email, row.kind),
    )


def _question(row: CalendarEvent, application: Application) -> CalendarQuestion:
    assert row.doubt is not None or row.cancels
    before = row.replaces
    return CalendarQuestion(
        id=row.id,
        kind=row.kind,
        title=row.title,
        application_id=application.id,
        company=application.company.name,
        position=application.position,
        day=row.day,
        starts_at=row.starts_at,
        ends_at=row.ends_at,
        local_time=row.local_time,
        doubt=row.doubt or DateDoubt.UNKNOWN_SENDER,
        sender=row.email.sender,
        quote=row.quote,
        cancels=row.cancels,
        current=CurrentTime(day=before.day, starts_at=before.starts_at) if before else None,
    )


def _worked_out(
    app: Application, kind: Literal["APPLICATION", "FOLLOW_UP"], day: date
) -> CalendarItem:
    """An item that follows from the application itself, not from a stored event."""
    return CalendarItem(
        id=None,
        kind=kind,
        title=None,
        application_id=app.id,
        company=app.company.name,
        position=app.position,
        day=day,
        starts_at=None,
        ends_at=None,
        link=None,
    )


def _to_finish(db: Session, user_id: int, today: date) -> list[CalendarItem]:
    """Every application that still has to be finished, on today: it is due until it is done."""
    unfinished = db.scalars(
        select(Application)
        .where(
            Application.user_id == user_id,
            Application.next_action == NextAction.FINISH_APPLICATION,
        )
        .options(joinedload(Application.company))
        .order_by(Application.id)
    )
    return [_worked_out(app, "APPLICATION", today) for app in unfinished]


def _follow_ups(db: Session, user_id: int) -> list[CalendarItem]:
    """The day each quiet application reaches the user's own "follow up after" setting.

    Counted from the last thing that happened, the user's own follow-up included, on the day it
    was for the user: an evening in America is already tomorrow in UTC.
    """
    zone = user_zone(db, user_id)

    def last_move(app: Application) -> date:
        moments = [
            m.astimezone(zone).date() for m in (app.last_activity_at, app.followed_up_at) if m
        ]
        return max(moments, default=app.applied_at)

    chosen = db.scalar(
        select(Preferences.follow_up_after_days).where(Preferences.user_id == user_id)
    )
    quiet_days = timedelta(days=chosen or FOLLOW_UP_AFTER_DAYS)
    waiting = db.scalars(
        select(Application)
        .where(
            Application.user_id == user_id,
            Application.status == ApplicationStatus.APPLIED,
            # Anything else is a next step the user picked instead of waiting.
            Application.next_action.in_((NextAction.WAITING, NextAction.FOLLOW_UP)),
        )
        .options(joinedload(Application.company))
        .order_by(Application.id)
    )
    return [
        _worked_out(
            app,
            "FOLLOW_UP",
            last_move(app) + quiet_days,
        )
        for app in waiting
    ]


# --- The user's answers ---


def question_dates(db: Session, email_id: int, undone: ApplicationStatus) -> None:
    """The user undid the change to `undone` this email made: ask about its dates again.

    They leave the calendar and wait as questions, so a date that was right after all is one
    click away. Only for a change that schedules something: a misread rejection says nothing
    against the interview in the same email. Not committed here.
    """
    if undone not in KIND_BY_STATUS:
        return
    db.execute(
        update(CalendarEvent)
        .where(
            CalendarEvent.email_id == email_id,
            CalendarEvent.state == CalendarEventState.ON_CALENDAR,
        )
        .values(state=CalendarEventState.ASK, doubt=DateDoubt.UNDONE)
    )


def _get_event(db: Session, user_id: int, event_id: int) -> CalendarEvent:
    event = db.get(CalendarEvent, event_id, with_for_update=True)
    if event is None or event.user_id != user_id:
        raise EventNotFoundError(event_id)
    return event


def confirm_event(
    db: Session,
    user_id: int,
    event_id: int,
    *,
    day: date | None = None,
    starts_at: datetime | None = None,
) -> None:
    """Put a questioned date on the calendar, as it is or at the time the user gives.

    `day` alone means the whole day. When the email offered several times, the others go: the
    user picked one.
    """
    event = _get_event(db, user_id, event_id)
    if event.cancels and event.replaces is not None:
        event.replaces.state = CalendarEventState.CANCELLED
        db.delete(event)
        db.commit()
        return

    length = event.ends_at - event.starts_at if event.ends_at and event.starts_at else None
    if starts_at is not None:
        event.starts_at, event.day = starts_at, day or starts_at.date()
        event.ends_at = starts_at + length if length else None
        event.local_time = None
    elif day is not None:
        event.day, event.starts_at, event.ends_at, event.local_time = day, None, None, None
    elif event.local_time is not None:
        raise TimeNeededError

    if event.doubt == DateDoubt.SEVERAL:
        db.execute(
            delete(CalendarEvent).where(
                CalendarEvent.email_id == event.email_id,
                CalendarEvent.id != event.id,
                CalendarEvent.doubt == DateDoubt.SEVERAL,
                CalendarEvent.state == CalendarEventState.ASK,
            )
        )
    target = event.replaces or event
    if target is not event:
        for field in ("title", "day", "starts_at", "ends_at", "ics_sequence"):
            setattr(target, field, getattr(event, field))
        # The link comes from the email: keep the old one when the new one doesn't have it.
        if event_link(event.email, event.kind) or not event_link(target.email, target.kind):
            target.email = event.email
        target.local_time = None
        db.delete(event)
    target.state, target.doubt = CalendarEventState.ON_CALENDAR, None
    db.commit()


def dismiss_event(db: Session, user_id: int, event_id: int) -> None:
    """Take it off the calendar, or turn a question down. The email and its status stay."""
    event = _get_event(db, user_id, event_id)
    if event.replaces_id is not None:
        db.delete(event)  # the event it wanted to change stays as it was
    else:
        event.state = CalendarEventState.DISMISSED
        _drop_proposals(db, event)
    db.commit()

"""Domain enums shared by models, schemas, and services."""

from enum import StrEnum


class ApplicationStatus(StrEnum):
    APPLIED = "APPLIED"
    OA = "OA"
    INTERVIEWING = "INTERVIEWING"
    OFFER = "OFFER"
    ACCEPTED = "ACCEPTED"
    REJECTED = "REJECTED"
    GHOSTED = "GHOSTED"
    WITHDRAWN = "WITHDRAWN"


class NextAction(StrEnum):
    FOLLOW_UP = "FOLLOW_UP"
    WAITING = "WAITING"
    PREPARE_OA = "PREPARE_OA"
    PREPARE_INTERVIEW = "PREPARE_INTERVIEW"
    SEND_EMAIL = "SEND_EMAIL"
    DECIDE = "DECIDE"
    # Started but not sent, or the company still needs something for it, like a profile.
    FINISH_APPLICATION = "FINISH_APPLICATION"
    NONE = "NONE"


class ApplicationSource(StrEnum):
    ATS = "ATS"
    REFERRAL = "REFERRAL"
    LINKEDIN = "LINKEDIN"
    COMPANY_SITE = "COMPANY_SITE"
    OTHER = "OTHER"


class EmailClassification(StrEnum):
    REJECTION = "REJECTION"
    OA_INVITE = "OA_INVITE"
    INTERVIEW_INVITE = "INTERVIEW_INVITE"
    OFFER = "OFFER"
    CONFIRMATION = "CONFIRMATION"
    OTHER = "OTHER"


class EventSource(StrEnum):
    MANUAL = "MANUAL"
    EMAIL = "EMAIL"
    SYSTEM = "SYSTEM"


class CalendarEventKind(StrEnum):
    INTERVIEW = "INTERVIEW"
    ASSESSMENT = "ASSESSMENT"
    DECISION = "DECISION"
    # When an unfinished application has to be finished.
    APPLICATION = "APPLICATION"


class CalendarEventState(StrEnum):
    # On the calendar: it was clear, or the user confirmed it.
    ON_CALENDAR = "ON_CALENDAR"
    # Above the calendar, waiting for the user (see DateDoubt).
    ASK = "ASK"
    # The user said it isn't an event. An update from the sender doesn't bring it back.
    DISMISSED = "DISMISSED"
    # The sender called it off. A new invite for the same event does bring it back.
    CANCELLED = "CANCELLED"


class DateDoubt(StrEnum):
    """Why JobBear asks about a date instead of putting it on the calendar."""

    UNKNOWN_SENDER = "UNKNOWN_SENDER"
    NO_TIME_ZONE = "NO_TIME_ZONE"
    UNCLEAR_DAY = "UNCLEAR_DAY"
    SEVERAL = "SEVERAL"
    PAST = "PAST"
    DIFFERENT_TIME = "DIFFERENT_TIME"
    # The user undid the status change this email made, so its date is in doubt too.
    UNDONE = "UNDONE"

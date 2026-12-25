import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.integrations.invites import ZONE_NAMES

# How email can reach this account, so the page offers the one action that works:
# "sync" = Gmail is on, "forwarding" = a personal forwarding address exists,
# "connect" = no way in yet (connect Gmail or fix the server's settings).
EmailAction = Literal["sync", "forwarding", "connect"]


# "name@company.com" or "company.com": a domain needs a dot, so a typo like "indeed" is
# refused instead of silently blocking nobody.
_SENDER = re.compile(r"(?:[^@\s,]+@)?[a-z0-9-]+(?:\.[a-z0-9-]+)+")


class PreferencesRead(BaseModel):
    # The goal in effect: the user's choice, or the server default from .env.
    weekly_goal: int
    # False while weekly_goal is only the .env default.
    weekly_goal_chosen: bool
    # Both in effect: the user's choice, or the server default.
    ghosted_after_days: int
    auto_update_above: int
    follow_up_after_days: int
    blocked_senders: list[str]
    onboarding_completed_at: datetime | None
    # None until a browser has told us.
    time_zone: str | None


class PreferencesUpdate(BaseModel):
    """PATCH /preferences. Leave a field out to keep it as it is."""

    weekly_goal: int | None = Field(default=None, ge=1, le=200)
    ghosted_after_days: int | None = Field(default=None, ge=7, le=90)
    auto_update_above: int | None = Field(default=None, ge=50, le=99)
    follow_up_after_days: int | None = Field(default=None, ge=3, le=60)
    # The whole list, not one entry to add: saving the same list twice changes nothing.
    blocked_senders: list[str] | None = Field(default=None, max_length=100)
    # true = finished or skipped onboarding (sets the time once); false = run it again.
    onboarding_completed: bool | None = None
    # The browser's, as an IANA name. Sent by the app itself, not a setting to fill in.
    time_zone: str | None = Field(default=None, max_length=64)

    @field_validator("time_zone")
    @classmethod
    def _known_zone(cls, zone: str | None) -> str | None:
        if zone is not None and zone not in ZONE_NAMES:
            raise ValueError("Unknown time zone")
        return zone

    @field_validator("blocked_senders")
    @classmethod
    def _tidy_senders(cls, senders: list[str] | None) -> list[str] | None:
        if senders is None:
            return None
        tidy = [sender.strip().lower().removeprefix("@") for sender in senders]
        for sender in tidy:
            if len(sender) > 320 or not _SENDER.fullmatch(sender):
                raise ValueError(f"'{sender[:80]}' is not an email address or a domain")
        return list(dict.fromkeys(tidy))  # no repeats, order kept


class OnboardingItem(BaseModel):
    id: str
    label: str
    done: bool
    # One plain sentence: what's there, or what to do next.
    detail: str
    # Only on the email item: which way in to offer. None on the others.
    action: EmailAction | None = None


class OnboardingStatus(BaseModel):
    completed_at: datetime | None
    items: list[OnboardingItem]

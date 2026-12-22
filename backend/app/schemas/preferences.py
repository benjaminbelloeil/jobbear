from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

# How email can reach this account, so the page offers the one action that works:
# "sync" = Gmail is on, "forwarding" = a personal forwarding address exists,
# "connect" = no way in yet (connect Gmail or fix the server's settings).
EmailAction = Literal["sync", "forwarding", "connect"]


class PreferencesRead(BaseModel):
    # The goal in effect: the user's choice, or the server default from .env.
    weekly_goal: int
    # False while weekly_goal is only the .env default.
    weekly_goal_chosen: bool
    # Both in effect: the user's choice, or the server default.
    ghosted_after_days: int
    auto_update_above: int
    onboarding_completed_at: datetime | None


class PreferencesUpdate(BaseModel):
    """PATCH /preferences. Leave a field out to keep it as it is."""

    weekly_goal: int | None = Field(default=None, ge=1, le=200)
    ghosted_after_days: int | None = Field(default=None, ge=7, le=90)
    auto_update_above: int | None = Field(default=None, ge=50, le=99)
    # true = finished or skipped onboarding (sets the time once); false = run it again.
    onboarding_completed: bool | None = None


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

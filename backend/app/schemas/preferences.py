from datetime import datetime

from pydantic import BaseModel, Field


class PreferencesRead(BaseModel):
    # The goal in effect: the user's choice, or the server default from .env.
    weekly_goal: int
    # False while weekly_goal is only the .env default.
    weekly_goal_chosen: bool
    onboarding_completed_at: datetime | None


class PreferencesUpdate(BaseModel):
    """PATCH /preferences. Leave a field out to keep it as it is."""

    weekly_goal: int | None = Field(default=None, ge=1, le=200)
    # true = finished or skipped onboarding (sets the time once); false = run it again.
    onboarding_completed: bool | None = None


class OnboardingItem(BaseModel):
    id: str
    label: str
    done: bool
    # One plain sentence: what's there, or what to do next.
    detail: str


class OnboardingStatus(BaseModel):
    completed_at: datetime | None
    items: list[OnboardingItem]

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


class AccountRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    email: str
    # None until the user gives one; the app then shows the email instead.
    name: str | None
    created_at: datetime


class AccountUpdate(BaseModel):
    """PATCH /account. An empty name clears it."""

    name: str | None = Field(max_length=100)

    @field_validator("name")
    @classmethod
    def _tidy(cls, name: str | None) -> str | None:
        return (" ".join(name.split()) or None) if name is not None else None


class AccountDelete(BaseModel):
    # Typed by hand, so a stray click (or a script with a stolen tab) can't delete an account.
    confirm_email: str = Field(max_length=320)

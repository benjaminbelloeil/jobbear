import re
from typing import Annotated, Literal

from pydantic import BaseModel, BeforeValidator, EmailStr, Field

from app.models.user import SIGNUP_SOURCE_LENGTH

_SOURCE = re.compile(rf"[a-z0-9][a-z0-9._-]{{0,{SIGNUP_SOURCE_LENGTH - 1}}}")


def clean_source(value: object) -> str | None:
    """The tag from a link like jobbear.org/?from=reddit, or None if it isn't a plain word.

    Never an error: anyone can type anything in an address, and an odd tag must not stop them
    signing in.
    """
    tag = value.strip().lower() if isinstance(value, str) else ""
    return tag if _SOURCE.fullmatch(tag) else None


SignupSource = Annotated[str | None, BeforeValidator(clean_source)]


class MagicLinkRequest(BaseModel):
    email: EmailStr
    source: SignupSource = None  # only kept if this makes a new account


class MagicLinkSent(BaseModel):
    # Always true: the same answer whether or not an email went out (see request_link).
    sent: bool = True
    # How this server delivers links: "email", or "log" (printed in the server's log, for
    # self-hosting without an email service). Server config, the same for every address,
    # so it says nothing about who has an account.
    delivery: Literal["email", "log"] = "email"


class VerifyRequest(BaseModel):
    token: str = Field(min_length=20, max_length=200)


class SignInMethods(BaseModel):
    google: bool  # this server has a Google client, so the page shows the button


class GoogleStart(BaseModel):
    url: str  # Google's page, to send the browser to
    flow: str  # kept by the browser and sent back with the code


class GoogleFinish(BaseModel):
    code: str = Field(min_length=1, max_length=2000)
    state: str = Field(min_length=1, max_length=200)
    flow: str = Field(min_length=1, max_length=2000)
    source: SignupSource = None  # only kept if this makes a new account


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


class Me(BaseModel):
    id: int
    email: str

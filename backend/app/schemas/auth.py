from typing import Literal

from pydantic import BaseModel, EmailStr, Field


class MagicLinkRequest(BaseModel):
    email: EmailStr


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


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


class Me(BaseModel):
    id: int
    email: str

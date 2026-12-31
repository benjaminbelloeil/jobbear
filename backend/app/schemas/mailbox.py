from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, SecretStr, StringConstraints

from app.models.mailbox import MailProvider
from app.schemas.application import ApplicationRead, ContactRead


class ConnectedMailbox(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    provider: MailProvider
    email: str


class MailboxRead(BaseModel):
    """What this server can send from, and the mailboxes this user connected, oldest first."""

    providers: list[MailProvider]
    mailboxes: list[ConnectedMailbox]


class ConnectWith(BaseModel):
    provider: Literal[MailProvider.GMAIL, MailProvider.OUTLOOK] = MailProvider.GMAIL


class ConnectPassword(BaseModel):
    """For the providers without a permission that only sends."""

    provider: Literal[MailProvider.ICLOUD, MailProvider.YAHOO]
    email: EmailStr = Field(max_length=320)
    # SecretStr: shows as ***** in logs and crash reports.
    password: SecretStr = Field(min_length=1, max_length=200)


class ConnectStart(BaseModel):
    url: str
    flow: str


class ConnectFinish(BaseModel):
    code: str = Field(min_length=1, max_length=2000)
    state: str = Field(min_length=1, max_length=200)
    flow: str = Field(min_length=1, max_length=4000)


class DueFollowUp(BaseModel):
    application: ApplicationRead
    contact: ContactRead
    # An earlier try got no answer from the provider: look in the Sent folder before sending again.
    # The id of that email, for after_email.
    maybe_sent: int | None


class ReplyRead(BaseModel):
    email_id: int
    # None: it waits in the Inbox, not linked to an application yet.
    application_id: int | None
    sender: str
    received_at: datetime


class SentEmailRead(BaseModel):
    """An email sent from JobBear, and the first answer to it that JobBear got."""

    id: int
    application_id: int
    company: str
    position: str
    to: str
    subject: str
    sent_at: datetime
    # False: the provider never answered, so it may not have gone out.
    sure: bool
    reply: ReplyRead | None


class SendFrom(BaseModel):
    provider: MailProvider
    email: str = Field(max_length=320)


class SendEmailRequest(BaseModel):
    """An email the user saw and confirmed."""

    # New for every email that is confirmed, the same when that one is tried again.
    request_key: str = Field(min_length=16, max_length=64, pattern=r"^[A-Za-z0-9-]+$")
    to: EmailStr = Field(max_length=320)
    # One line: a line break would start another header.
    subject: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, min_length=1, max_length=300, pattern=r"^[^\r\n\x00]*$"
        ),
    ]
    body: str = Field(min_length=1, max_length=10_000)
    resume_id: int | None = None
    # From the list of due follow-ups: refused if this one isn't due anymore.
    follow_up: bool = False
    # The user was told that this earlier email went out, or may have, and wants a new one too.
    after_email: int | None = None
    # The mailbox the page named when they confirmed. Refused if it isn't connected anymore.
    # None: a page from before this was sent. Refused too, with a sentence that page can show.
    mailbox: SendFrom | None = None


class SendEmailResult(BaseModel):
    # SENT, UNKNOWN (look in the Sent folder), FAILED or SENDING (the first try is still going).
    # EARLIER_SENT: an earlier version went out under this key, and this text didn't.
    state: str
    # With UNKNOWN: which email that is, for after_email.
    email_id: int | None = None

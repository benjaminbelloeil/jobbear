"""What every way of sending from the user's own mailbox shares.

gmail_send.py and outlook_send.py use a permission that can only send. smtp_send.py (iCloud,
Yahoo) logs in with an app password. Who may send what, and when, is services/mailbox.py.
"""

from dataclasses import dataclass
from email.message import EmailMessage
from email.policy import SMTP

from email_validator import validate_email


class MailboxError(Exception):
    """The provider refused, didn't answer, or answered something we can't use. Nothing was sent."""


class AccessLostError(MailboxError):
    """The user took the permission back, or it expired. They have to connect again."""


class MissingPermissionError(MailboxError):
    """The user connected, but didn't allow sending email."""


class WrongPasswordError(MailboxError):
    """The provider didn't accept this address with this app password."""


class AttachmentTooLargeError(MailboxError):
    """This provider doesn't take a file this big."""


class MaybeSentError(Exception):
    """The provider got the email, but its answer never came: it may have been sent."""


@dataclass(frozen=True)
class Connected:
    email: str
    # A refresh token, or an app password: whatever opens the mailbox next time.
    key: str


@dataclass(frozen=True)
class Attachment:
    file_name: str
    data: bytes


def ascii_address(address: str) -> str:
    """The address as mail servers read it: jobs@büro.de is jobs@xn--bro-hoa.de to them. Unchanged
    if the part before the @ isn't plain letters: that has no such form."""
    return validate_email(address, check_deliverability=False).ascii_email or address


def build_message(
    *, sender: str, to: str, subject: str, body: str, attachment: Attachment | None
) -> bytes:
    """The email as it travels. EmailMessage refuses a line break in a header, so an address or
    a subject can't add a hidden copy to somebody else."""
    message = EmailMessage(policy=SMTP)
    message["From"] = sender
    message["To"] = ascii_address(to)
    message["Subject"] = subject
    message.set_content(body)
    if attachment is not None:
        message.add_attachment(
            attachment.data, maintype="application", subtype="pdf", filename=attachment.file_name
        )
    return message.as_bytes()

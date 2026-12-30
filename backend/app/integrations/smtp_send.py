"""Sending from iCloud and Yahoo. Neither has a permission that only sends, so the user makes an
app password there and JobBear logs in with it over SMTP.

An app password opens more than sending (it can read the mailbox too). JobBear only ever uses it
here, to send. The servers are a fixed list: an address typed by the user would let them point
JobBear at any computer, including ones inside our own network.

Many hosts block SMTP, Railway's Hobby plan among them: SMTP_SENDING_ENABLED says it works here.
"""

import logging
import smtplib
import ssl
from collections.abc import Iterator
from contextlib import contextmanager

from app.integrations.mail_sending import (
    AccessLostError,
    Connected,
    MailboxError,
    MaybeSentError,
    WrongPasswordError,
    ascii_address,
)

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 20
IMPLICIT_TLS_PORT = 465
SERVERS = {
    "icloud": ("smtp.mail.me.com", 587),
    "yahoo": ("smtp.mail.yahoo.com", IMPLICIT_TLS_PORT),
}


def _open(provider: str) -> smtplib.SMTP:
    """An encrypted connection. The certificate is checked before the password is sent."""
    host, port = SERVERS[provider]
    context = ssl.create_default_context()
    if port == IMPLICIT_TLS_PORT:
        return smtplib.SMTP_SSL(host, port, timeout=TIMEOUT_SECONDS, context=context)
    server = smtplib.SMTP(host, port, timeout=TIMEOUT_SECONDS)
    try:
        server.starttls(context=context)
    except BaseException:
        server.close()
        raise
    return server


@contextmanager
def _logged_in(provider: str, email: str, password: str) -> Iterator[smtplib.SMTP]:
    try:
        server = _open(provider)
    except (OSError, smtplib.SMTPException) as e:
        raise MailboxError("The mail server could not be reached.") from e
    try:
        try:
            server.login(email, password)
        except (smtplib.SMTPAuthenticationError, UnicodeError) as e:
            # 4xx is "not now", which says nothing about the password: it is kept.
            if isinstance(e, smtplib.SMTPAuthenticationError) and e.smtp_code < 500:
                raise MailboxError("The mail server can't check the password now.") from e
            raise WrongPasswordError("The mail server refused the password.") from e
        except (OSError, smtplib.SMTPException) as e:
            raise MailboxError("The mail server didn't let us log in.") from e
        yield server
    finally:
        # Only closes: a goodbye that fails would hide what happened to the email.
        server.close()


def connect(provider: str, email: str, password: str) -> Connected:
    """Try the password once, without sending anything."""
    # Shown in groups with spaces, which aren't part of it.
    password = "".join(password.split())
    with _logged_in(provider, email, password):
        return Connected(email=email.lower(), key=password)


def send(provider: str, email: str, password: str, to: str, message: bytes) -> None:
    """Send it, with a copy to the user: over SMTP it wouldn't show in their Sent folder.

    MailboxError: surely not sent. MaybeSentError: nobody knows, so it must not be tried again.
    """
    to = ascii_address(to)
    try:
        with _logged_in(provider, email, password) as server:
            try:
                refused = server.sendmail(email, [to, email], message)
            except (smtplib.SMTPResponseException, smtplib.SMTPRecipientsRefused) as e:
                # The server answered no.
                logger.warning("%s refused an email: %s", provider, type(e).__name__)
                raise MailboxError("The mail server refused the email.") from e
            except (smtplib.SMTPNotSupportedError, UnicodeError) as e:
                raise MailboxError("The mail server can't send to this address.") from e
            except (OSError, smtplib.SMTPException) as e:
                raise MaybeSentError from e
    except WrongPasswordError as e:
        raise AccessLostError("The app password no longer works.") from e
    if to in refused:
        # Only the user's own copy went out.
        raise MailboxError("The mail server refused the company's address.")

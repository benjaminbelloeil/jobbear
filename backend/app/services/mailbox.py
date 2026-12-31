"""Send an email from the user's own mailbox, after they confirmed it.

JobBear prepares follow-ups by itself, but every email that goes out is one the user saw and
confirmed: only POST /applications/{id}/send-email gets here, and no scheduled job does.

Never twice. The row in sent_emails is saved before the provider is called, under the key the page
gave the confirmed email. The same key again (a double click, a retry after a lost connection)
returns what happened the first time, also if the text was edited in between: then only the first
went. If the provider's answer gets lost, the state is UNKNOWN and nothing is tried again: the user
looks in their Sent folder.

A page can lose its key: closed, reloaded, signed out. So a new key isn't trusted either. While an
earlier email to the company may have gone out, or did in the last day, a new one is refused until
the user has seen that and confirmed again. The yes names that one email (after_email), so it
doesn't cover one that came later.

Connecting works like signing in with Google (services.google_signin): the signed `flow` also
names the user, so nobody can be tricked into connecting somebody else's mailbox. That is for
Gmail and Outlook. iCloud and Yahoo are connected with an app password.
"""

import base64
import hashlib
import hmac
import json
import secrets
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from email.utils import formataddr

import httpx
import jwt
from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import distinct_on, insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.config import Settings
from app.integrations import gmail_send, mail_sending, outlook_send, smtp_send
from app.integrations.mail_addresses import can_receive
from app.integrations.mail_sending import (
    AccessLostError,
    Attachment,
    Connected,
    MailboxError,
    MaybeSentError,
)
from app.models import (
    Application,
    MailboxConnection,
    MailProvider,
    Resume,
    SendState,
    SentEmail,
    User,
)
from app.schemas.application import ApplicationRead
from app.schemas.mailbox import DueFollowUp, SendEmailRequest
from app.services.billing import has_email_access
from app.services.contact import UndeliverableError, find_contact
from app.services.follow_ups import follow_up_due
from app.services.status_rules import set_followed_up

FLOW_AUDIENCE = "connect-mailbox"
FLOW_MINUTES = 10
# Far more than anyone follows up in a day; keeps a stolen session from sending spam.
MAX_PER_DAY = 50
# A row still SENDING after this belongs to a server that stopped halfway.
STUCK_AFTER = timedelta(minutes=2)
MAX_DUE = 50
# A second email to the same company this soon is asked about first.
ASK_WITHIN = timedelta(days=1)


class InvalidFlowError(Exception):
    """This user didn't start this connection in this browser, or started it too long ago."""


class NotConnectedError(Exception):
    """The mailbox they confirmed sending from isn't connected, or not anymore."""


class OldPageError(Exception):
    """A page from before an update: it doesn't say which mailbox they confirmed."""


class NotDueError(Exception):
    """The follow-up was already sent, or the company answered meanwhile."""


class AskFirstError(Exception):
    """An earlier email to them: still_sending, maybe_sent or already_sent."""

    def __init__(self, reason: str, email_id: int) -> None:
        super().__init__(reason)
        self.reason = reason
        self.email_id = email_id


class NeedsPassError(Exception):
    """No trial or pass, so nothing new is sent."""


class ApplicationGoneError(Exception):
    """Deleted while its email was being prepared."""


class DailyLimitError(Exception):
    """MAX_PER_DAY emails in the last 24 hours."""


@dataclass(frozen=True)
class Start:
    url: str
    flow: str


def valid_key(settings: Settings) -> bool:
    try:
        Fernet(settings.mailbox_encryption_key)
    except ValueError:
        return False
    return True


def providers(settings: Settings) -> list[MailProvider]:
    """The mailboxes this server can send from."""
    if not settings.mailbox_encryption_key:
        return []
    found = []
    if settings.gmail_send_client_id and settings.gmail_send_client_secret:
        found.append(MailProvider.GMAIL)
    if settings.outlook_send_client_id and settings.outlook_send_client_secret:
        found.append(MailProvider.OUTLOOK)
    if settings.smtp_sending_enabled:
        found += [MailProvider.ICLOUD, MailProvider.YAHOO]
    return found


def connections(db: Session, settings: Settings, user_id: int) -> Sequence[MailboxConnection]:
    """The mailboxes this user connected that this server can still send from, oldest first."""
    return db.scalars(
        select(MailboxConnection)
        .where(
            MailboxConnection.user_id == user_id,
            MailboxConnection.provider.in_(providers(settings)),
        )
        .order_by(MailboxConnection.id)
    ).all()


def start(settings: Settings, user: User, provider: MailProvider, now: datetime) -> Start:
    state, nonce, verifier = (secrets.token_urlsafe(32) for _ in range(3))
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
    flow = jwt.encode(
        {
            "aud": FLOW_AUDIENCE,
            "sub": str(user.id),
            "exp": now + timedelta(minutes=FLOW_MINUTES),
            "state": state,
            "nonce": nonce,
            "verifier": verifier,
            "provider": provider,
        },
        settings.jwt_secret,
        algorithm=settings.jwt_algorithm,
    )
    service = outlook_send if provider == MailProvider.OUTLOOK else gmail_send
    url = service.authorize_url(
        settings, state=state, nonce=nonce, code_challenge=challenge.rstrip(b"=").decode()
    )
    return Start(url=url, flow=flow)


def finish(
    db: Session,
    settings: Settings,
    user: User,
    *,
    code: str,
    state: str,
    flow: str,
    client: httpx.Client,
) -> None:
    """Keep the key to the mailbox. Raises InvalidFlowError or a MailboxError."""
    try:
        claims = jwt.decode(
            flow,
            settings.jwt_secret,
            algorithms=[settings.jwt_algorithm],
            audience=FLOW_AUDIENCE,
            options={"require": ["aud", "sub", "exp", "state", "nonce", "verifier", "provider"]},
        )
    except jwt.InvalidTokenError as e:
        raise InvalidFlowError from e
    if claims["sub"] != str(user.id) or not hmac.compare_digest(
        str(claims["state"]).encode(), state.encode()
    ):
        raise InvalidFlowError
    provider = MailProvider(claims["provider"])
    if provider not in providers(settings):
        raise InvalidFlowError
    service = outlook_send if provider == MailProvider.OUTLOOK else gmail_send
    connected = service.connect(
        settings, code=code, code_verifier=claims["verifier"], nonce=claims["nonce"], client=client
    )
    _keep(db, settings, user.id, provider, connected)


def connect_with_password(
    db: Session,
    settings: Settings,
    user: User,
    *,
    provider: MailProvider,
    email: str,
    password: str,
) -> None:
    """Log in once to check the app password, and keep it. Raises a MailboxError."""
    connected = smtp_send.connect(provider, email, password)
    _keep(db, settings, user.id, provider, connected)


def _keep(
    db: Session, settings: Settings, user_id: int, provider: MailProvider, connected: Connected
) -> None:
    """Add the mailbox, or give the one with this address its new key."""
    # The old key isn't given back to Google: that would take back the new permission too.
    key = _locked(settings, connected.key)
    db.execute(
        insert(MailboxConnection)
        .values(user_id=user_id, provider=provider, email=connected.email, refresh_token=key)
        .on_conflict_do_update(
            constraint="uq_mailbox_connections_address", set_={"refresh_token": key}
        )
    )
    db.commit()


def google_keys(db: Session, settings: Settings, user_id: int) -> list[str]:
    """The keys to give back to Google. The other providers have no way to give one back."""
    rows = db.scalars(
        select(MailboxConnection.refresh_token).where(
            MailboxConnection.user_id == user_id, MailboxConnection.provider == MailProvider.GMAIL
        )
    )
    return [key for row in rows if (key := _unlocked(settings, row)) is not None]


def disconnect(
    db: Session, settings: Settings, user_id: int, mailbox_id: int, client: httpx.Client
) -> None:
    """Forget one mailbox. If it is a Gmail, tell Google that its key is no longer needed."""
    row = db.execute(
        delete(MailboxConnection)
        .where(MailboxConnection.id == mailbox_id, MailboxConnection.user_id == user_id)
        .returning(MailboxConnection.provider, MailboxConnection.refresh_token)
    ).one_or_none()
    db.commit()
    if row is None or row.provider != MailProvider.GMAIL:
        return
    token = _unlocked(settings, row.refresh_token)
    if token is not None:
        gmail_send.revoke(token, client)


def _locked(settings: Settings, token: str) -> bytes:
    return Fernet(settings.mailbox_encryption_key).encrypt(token.encode())


def _unlocked(settings: Settings, token: bytes) -> str | None:
    """None if MAILBOX_ENCRYPTION_KEY is another one than when it was saved."""
    try:
        return Fernet(settings.mailbox_encryption_key).decrypt(token).decode()
    except (InvalidToken, ValueError):
        return None


def due_follow_ups(db: Session, user_id: int, now: datetime) -> list[DueFollowUp]:
    """Every follow-up whose day has come, with who to write to, the longest wait first."""
    applications = db.scalars(
        select(Application)
        .where(Application.user_id == user_id, follow_up_due(db, user_id, now))
        .options(selectinload(Application.company), selectinload(Application.emails))
        .order_by(Application.applied_at, Application.id)
        .limit(MAX_DUE)
    ).all()
    latest = {
        email.application_id: email
        for email in _latest(db, [row.id for row in applications])
        if email.state != SendState.SENT
    }
    return [
        DueFollowUp(
            application=ApplicationRead.model_validate(row),
            contact=find_contact(row),
            maybe_sent=latest[row.id].id if row.id in latest else None,
        )
        for row in applications
    ]


def send(
    db: Session,
    settings: Settings,
    user: User,
    application: Application,
    email: SendEmailRequest,
    now: datetime,
    client: httpx.Client,
) -> SentEmail:
    """Send one confirmed email. The row says how it went; the errors mean nothing was tried."""
    # One at a time per account, before anything is looked up: of two requests at once, the second
    # has to see what the first one saved.
    db.execute(select(User.id).where(User.id == user.id).with_for_update())
    earlier = _with_key(db, user.id, email.request_key)
    if earlier is not None:
        return _settled(db, earlier, now)
    # Only now: what happened to an earlier email can be read without a pass.
    if not has_email_access(user, settings, now):
        raise NeedsPassError
    confirmed = email.mailbox
    if confirmed is None:
        raise OldPageError
    mailbox = next(
        (
            row
            for row in connections(db, settings, user.id)
            if (row.provider, row.email) == (confirmed.provider, confirmed.email)
        ),
        None,
    )
    token = _unlocked(settings, mailbox.refresh_token) if mailbox is not None else None
    if mailbox is None or token is None:
        raise NotConnectedError
    # Read now: after the commit below, the row may be another connection.
    used, provider, address = mailbox.refresh_token, mailbox.provider, mailbox.email
    if _sent_today(db, user.id, now) >= MAX_PER_DAY:
        raise DailyLimitError
    if email.follow_up and not _is_due(db, user.id, application.id, now):
        raise NotDueError
    for latest in _latest(db, [application.id]):
        _ask_first(latest, now, confirmed=latest.id == email.after_email)
    if not can_receive(email.to):
        raise UndeliverableError(email.to)
    attachment = _resume(db, user.id, email.resume_id)
    message = (
        outlook_send.build_message(
            to=email.to, subject=email.subject, body=email.body, attachment=attachment
        )
        if provider == MailProvider.OUTLOOK
        else mail_sending.build_message(
            sender=formataddr((user.name or "", address)),
            to=email.to,
            subject=email.subject,
            body=email.body,
            attachment=attachment,
        )
    )
    row = SentEmail(
        user_id=user.id,
        application_id=application.id,
        request_key=email.request_key,
        fingerprint=fingerprint(email),
        to_address=email.to,
        subject=email.subject,
        created_at=now,
    )
    db.add(row)
    # Saved before the provider hears about it. Also ends the lock, so others don't wait for it.
    try:
        db.commit()
    except IntegrityError as e:
        db.rollback()
        raise ApplicationGoneError from e

    row_id, application_id = row.id, application.id
    state = SendState.UNKNOWN
    renewed = None
    try:
        if provider == MailProvider.OUTLOOK:
            renewed = outlook_send.send(settings, token, message, client)
        elif provider == MailProvider.GMAIL:
            gmail_send.send(settings, token, message, client)
        else:
            smtp_send.send(provider, address, token, email.to, message)
        state = SendState.SENT
    except AccessLostError:
        state = SendState.FAILED
        # Only the one that failed: they may have connected again meanwhile.
        db.execute(
            delete(MailboxConnection).where(
                MailboxConnection.user_id == user.id, MailboxConnection.refresh_token == used
            )
        )
        raise
    except MailboxError:
        state = SendState.FAILED
        raise
    except MaybeSentError:
        pass
    finally:
        # Both read again: a lot can change while the provider answers. The application is locked
        # first, as in forget_application: in another order, the two could wait for each other.
        written = db.get(Application, application_id, populate_existing=True, with_for_update=True)
        saved = db.get(SentEmail, row_id, populate_existing=True)
        # Not if they removed the email meanwhile (forget_sent): its reminder is back already.
        if (
            state == SendState.SENT
            and written is not None
            and saved is not None
            and saved.application_id == application_id
        ):
            saved.followed_up_before = written.followed_up_at
            set_followed_up(written, now)
        if saved is not None:  # None: the account was deleted meanwhile
            saved.state = state
        if renewed is not None:
            # Microsoft's keys run out: each email brings a new one. Not over a newer connection.
            db.execute(
                update(MailboxConnection)
                .where(
                    MailboxConnection.user_id == user.id, MailboxConnection.refresh_token == used
                )
                .values(refresh_token=_locked(settings, renewed))
            )
        db.commit()
    return row


def fingerprint(email: SendEmailRequest) -> str:
    message = json.dumps([email.to, email.subject, email.body, email.resume_id])
    return hashlib.sha256(message.encode()).hexdigest()


def forget_application(db: Session, application_id: int) -> None:
    """Before deleting it: its emails still count for the daily limit, without who and what."""
    # An email being saved right now finishes first and is cleared too; a later one finds nothing.
    db.execute(select(Application.id).where(Application.id == application_id).with_for_update())
    db.execute(
        update(SentEmail)
        .where(SentEmail.application_id == application_id)
        .values(to_address="", subject="")
    )


def forget_sent(db: Session, user_id: int, sent_id: int) -> bool:
    """Take one email off the user's list, such as a test. False if there is no such email.

    The one in their mailbox stays. The row does too, without who and what: it still counts for
    the daily limit, and its key still can't be sent twice.
    """
    mine = (
        SentEmail.id == sent_id,
        SentEmail.user_id == user_id,
        SentEmail.state.in_((SendState.SENT, SendState.UNKNOWN)),
    )
    application_id = db.scalar(select(SentEmail.application_id).where(*mine))
    if application_id is None:  # also one whose application is gone, or that was removed before
        return False
    # The application first, as in send() and forget_application().
    application = db.get(Application, application_id, populate_existing=True, with_for_update=True)
    row = db.scalar(select(SentEmail).where(*mine).with_for_update())
    if row is None:
        return False
    if application is not None and application.followed_up_at == row.created_at:
        # This email started the wait for an answer, so the reminder goes back to where it was.
        # Emails from before followed_up_before existed only have the other emails to go by.
        # The next step stays: the user may have chosen it since.
        application.followed_up_at = row.followed_up_before or db.scalar(
            select(func.max(SentEmail.created_at)).where(
                SentEmail.application_id == application_id,
                SentEmail.id != row.id,
                SentEmail.state == SendState.SENT,
            )
        )
    # A later email that would go back to this one goes back to what was before it instead.
    db.execute(
        update(SentEmail)
        .where(
            SentEmail.application_id == application_id,
            SentEmail.followed_up_before == row.created_at,
        )
        .values(followed_up_before=row.followed_up_before)
    )
    row.application_id, row.to_address, row.subject = None, "", ""
    db.commit()
    return True


def _latest(db: Session, application_ids: list[int]) -> Sequence[SentEmail]:
    """The last email of each application, leaving out the ones that surely didn't go out."""
    return db.scalars(
        select(SentEmail)
        .where(SentEmail.application_id.in_(application_ids), SentEmail.state != SendState.FAILED)
        .ext(distinct_on(SentEmail.application_id))
        .order_by(SentEmail.application_id, SentEmail.created_at.desc(), SentEmail.id.desc())
    ).all()


def _ask_first(latest: SentEmail, now: datetime, *, confirmed: bool) -> None:
    age = now - latest.created_at
    if latest.state == SendState.SENDING and age <= STUCK_AFTER:
        raise AskFirstError("still_sending", latest.id)  # nothing to decide yet
    if confirmed:
        return
    if latest.state != SendState.SENT:
        raise AskFirstError("maybe_sent", latest.id)
    if age <= ASK_WITHIN:
        raise AskFirstError("already_sent", latest.id)


def _with_key(db: Session, user_id: int, key: str) -> SentEmail | None:
    return db.scalar(
        select(SentEmail).where(SentEmail.user_id == user_id, SentEmail.request_key == key)
    )


def _settled(db: Session, row: SentEmail, now: datetime) -> SentEmail:
    if row.state == SendState.SENDING and now - row.created_at > STUCK_AFTER:
        # Only if it still is: the first try may have finished just now.
        db.execute(
            update(SentEmail)
            .where(SentEmail.id == row.id, SentEmail.state == SendState.SENDING)
            .values(state=SendState.UNKNOWN)
        )
        db.commit()
        db.refresh(row)
    return row


def _sent_today(db: Session, user_id: int, now: datetime) -> int:
    return (
        db.scalar(
            select(func.count())
            .select_from(SentEmail)
            .where(
                SentEmail.user_id == user_id,
                SentEmail.created_at > now - timedelta(days=1),
                SentEmail.state != SendState.FAILED,
            )
        )
        or 0
    )


def _is_due(db: Session, user_id: int, application_id: int, now: datetime) -> bool:
    due = db.scalar(
        select(Application.id).where(
            Application.id == application_id,
            Application.user_id == user_id,
            follow_up_due(db, user_id, now),
        )
    )
    return due is not None


class ResumeNotFoundError(Exception):
    """Not one of this user's resumes."""


def _resume(db: Session, user_id: int, resume_id: int | None) -> Attachment | None:
    if resume_id is None:
        return None
    resume = db.scalar(select(Resume).where(Resume.id == resume_id, Resume.user_id == user_id))
    if resume is None:
        raise ResumeNotFoundError
    return Attachment(resume.file_name, resume.data)

"""Which of the emails sent from JobBear were answered (GET /sent-emails).

Worked out on every read, never stored. JobBear can't look into the user's mailbox, so it only
knows the replies that reach it like any other email: by forwarding, or the Gmail sync.

A reply is an email that came after the one sent and isn't an automatic answer, and either:
    - its subject is "Re: " and the subject that was sent, whoever wrote it; or
    - it comes from the address that was written to; or
    - it is about the same application and a person at that company wrote it. Free mail domains
      (gmail.com) are shared by everyone, so there only the address itself counts.
"""

import re
from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import Row, select
from sqlalchemy.orm import Session, joinedload

from app.integrations.email_parsing import email_address
from app.integrations.mail_addresses import automatic_mailbox
from app.integrations.matching import FREE_MAIL, is_ats, own_domain, sender_domain
from app.models import Application, Email, SendState, SentEmail
from app.schemas.mailbox import ReplyRead, SentEmailRead

MAX_SENT = 100

# "Re:" in the languages mail programs write it in, also inside a forward ("FW: RE: ...").
_FORWARDS = r"(?:(?:fwd?|rv|wg|tr)\s*:\s*)*"
_REPLY = re.compile(rf"^\s*{_FORWARDS}(?:(?:re|aw|sv|antw|ref)\s*(?:\[\d+\])?\s*:\s*)+", re.I)
_AUTOMATIC = re.compile(
    r"^\s*(?:re\s*:\s*)?(?:auto(?:matic)?[- ]?(?:reply|response)|out of (?:the )?office"
    r"|respuesta autom[aá]tica|undeliverable|delivery status|mail delivery|returned mail)",
    re.I,
)

type _Received = Row[int, int | None, str, str | None, str, datetime]


def _plain(subject: str) -> str:
    return " ".join(subject.lower().split())


def _answered_subject(subject: str) -> str | None:
    """The subject a reply answers, or None if this isn't a reply."""
    prefix = _REPLY.match(subject)
    return _plain(subject[prefix.end() :]) or None if prefix else None


def _addresses(sender: str, reply_to: str | None) -> list[str]:
    return [
        address for header in (sender, reply_to) if header and (address := email_address(header))
    ]


def _same_company(address: str, to: str) -> bool:
    domain, theirs = sender_domain(address), sender_domain(to)
    if domain is None or theirs is None or theirs in FREE_MAIL or is_ats(theirs):
        return False
    return own_domain(domain) == own_domain(theirs) and not automatic_mailbox(address)


def _is_reply(email: _Received, sent: SentEmail) -> bool:
    # A forward says when the original came to the minute, so the seconds don't count.
    if email.received_at < sent.created_at.replace(second=0, microsecond=0):
        return False
    if _AUTOMATIC.match(email.subject):
        return False
    if email.application_id not in (None, sent.application_id):
        return False
    if _answered_subject(email.subject) == _plain(sent.subject):
        return True
    addresses = _addresses(email.sender, email.reply_to)
    if sent.to_address.lower() in addresses:
        return True
    return email.application_id is not None and any(
        _same_company(address, sent.to_address) for address in addresses
    )


def sent_emails(
    db: Session, user_id: int, application_id: int | None = None
) -> list[SentEmailRead]:
    """The emails that went out, or may have, newest first, each with its first reply."""
    query = (
        select(SentEmail, Application)
        .join(Application, Application.id == SentEmail.application_id)
        .options(joinedload(Application.company))
        .where(
            SentEmail.user_id == user_id,
            SentEmail.state.in_((SendState.SENT, SendState.UNKNOWN)),
        )
        .order_by(SentEmail.created_at.desc(), SentEmail.id.desc())
        .limit(MAX_SENT)
    )
    if application_id is not None:
        query = query.where(SentEmail.application_id == application_id)
    rows = db.execute(query).all()
    if not rows:
        return []
    since = min(sent.created_at for sent, _ in rows).replace(second=0, microsecond=0)
    # Without the text: only who wrote, when and about what.
    received: Sequence[_Received] = db.execute(
        select(
            Email.id,
            Email.application_id,
            Email.sender,
            Email.reply_to,
            Email.subject,
            Email.received_at,
        )
        .where(Email.user_id == user_id, Email.received_at >= since)
        .order_by(Email.received_at, Email.id)
    ).all()

    def read(sent: SentEmail, application: Application) -> SentEmailRead:
        reply = next((email for email in received if _is_reply(email, sent)), None)
        return SentEmailRead(
            id=sent.id,
            application_id=application.id,
            company=application.company.name,
            position=application.position,
            to=sent.to_address,
            subject=sent.subject,
            sent_at=sent.created_at,
            sure=sent.state == SendState.SENT,
            reply=reply
            and ReplyRead(
                email_id=reply.id,
                application_id=reply.application_id,
                sender=reply.sender,
                received_at=reply.received_at,
            ),
        )

    return [read(sent, application) for sent, application in rows]


def application_answered(db: Session, email: Email) -> Application | None:
    """The application whose email this one answers, by its "Re:" subject. None if it's unclear.

    Surer than the sender's name or domain: a recruiter can answer from any address.
    """
    subject = _answered_subject(email.subject)
    if subject is None:
        return None
    sent = db.scalars(
        select(SentEmail).where(
            SentEmail.user_id == email.user_id,
            SentEmail.application_id.is_not(None),
            SentEmail.state.in_((SendState.SENT, SendState.UNKNOWN)),
        )
    )
    found = {
        row.application_id
        for row in sent
        if _plain(row.subject) == subject
        and row.created_at.replace(second=0, microsecond=0) <= email.received_at
    }
    return db.get(Application, found.pop()) if len(found) == 1 else None

"""Your account: your name, a copy of everything JobBear stores, and deleting it all.

Export and delete are promises made to people who forward their email here, so both cover
every table that holds a user's data. A new table with a `user_id` belongs in `export_data`
too; deletion follows by itself, because every such foreign key is ON DELETE CASCADE
(tests/test_account.py checks both).
"""

import logging
from base64 import b64encode
from datetime import datetime
from typing import Any

from sqlalchemy import delete, inspect, select
from sqlalchemy.orm import Session

from app.db import Base
from app.models import (
    Application,
    ApplicationLink,
    CalendarEvent,
    Company,
    Email,
    ExtensionConnection,
    MailboxConnection,
    PassPurchase,
    PassRenewal,
    Resume,
    SentEmail,
    StatusEvent,
    User,
)
from app.models.preferences import Preferences
from app.models.user import LoginToken, NoAccountNotice
from app.services.billing import PaymentProvider, stop_renewal_for_deletion

logger = logging.getLogger(__name__)

EXPORT_VERSION = 1


class ConfirmationMismatchError(Exception):
    """The typed email isn't this account's: nothing was deleted."""


def update_name(db: Session, user: User, name: str | None) -> User:
    user.name = name
    db.commit()
    db.refresh(user)
    return user


def _row(instance: Base, *, skip: frozenset[str] = frozenset({"user_id"})) -> dict[str, Any]:
    """Every column of a row, by name. Reading them off the mapper means a column added
    later is exported without anyone remembering to list it here."""
    return {
        column.key: getattr(instance, column.key)
        for column in inspect(instance).mapper.column_attrs
        if column.key not in skip
    }


def export_data(db: Session, user: User, now: datetime) -> dict[str, Any]:
    """Everything stored about this user, as plain data ready for JSON."""
    mine = user.id
    prefs = db.get(Preferences, mine)
    events = (
        select(StatusEvent)
        .join(Application, Application.id == StatusEvent.application_id)
        .where(Application.user_id == mine)
        .order_by(StatusEvent.occurred_at, StatusEvent.id)
    )
    links = (
        select(ApplicationLink)
        .join(Application, Application.id == ApplicationLink.application_id)
        .where(Application.user_id == mine)
        .order_by(ApplicationLink.id)
    )
    return {
        "version": EXPORT_VERSION,
        "exported_at": now,
        "account": _row(user),
        "preferences": _row(prefs) if prefs is not None else None,
        "companies": [
            _row(row)
            for row in db.scalars(
                select(Company).where(Company.user_id == mine).order_by(Company.id)
            )
        ],
        "applications": [
            _row(row)
            for row in db.scalars(
                select(Application).where(Application.user_id == mine).order_by(Application.id)
            )
        ],
        # The PDF as base64: JSON has no way to hold bytes.
        "resumes": [
            {**_row(row), "data": b64encode(row.data).decode("ascii")}
            for row in db.scalars(select(Resume).where(Resume.user_id == mine).order_by(Resume.id))
        ],
        "application_links": [_row(row) for row in db.scalars(links)],
        "status_events": [_row(row) for row in db.scalars(events)],
        "emails": [
            _row(row)
            for row in db.scalars(select(Email).where(Email.user_id == mine).order_by(Email.id))
        ],
        "calendar_events": [
            _row(row)
            for row in db.scalars(
                select(CalendarEvent)
                .where(CalendarEvent.user_id == mine)
                .order_by(CalendarEvent.id)
            )
        ],
        # Without the key's hash: it is a credential, and says nothing about the user.
        "extension_connections": [
            _row(row, skip=frozenset({"user_id", "key_hash"}))
            for row in db.scalars(
                select(ExtensionConnection)
                .where(ExtensionConnection.user_id == mine)
                .order_by(ExtensionConnection.id)
            )
        ],
        # Without the key to the mailbox: whoever has it could send email as the user.
        "mailbox_connections": [
            _row(row, skip=frozenset({"user_id", "refresh_token"}))
            for row in db.scalars(
                select(MailboxConnection).where(MailboxConnection.user_id == mine)
            )
        ],
        "sent_emails": [
            _row(row, skip=frozenset({"user_id", "fingerprint"}))
            for row in db.scalars(
                select(SentEmail).where(SentEmail.user_id == mine).order_by(SentEmail.id)
            )
        ],
        "pass_purchases": [
            _row(row)
            for row in db.scalars(
                select(PassPurchase).where(PassPurchase.user_id == mine).order_by(PassPurchase.id)
            )
        ],
        "pass_renewals": [
            _row(row)
            for row in db.scalars(
                select(PassRenewal).where(PassRenewal.user_id == mine).order_by(PassRenewal.id)
            )
        ],
    }


def delete_account(db: Session, user: User, confirm_email: str, provider: PaymentProvider) -> None:
    """Delete the user and everything that belongs to them. Can't be undone.

    One DELETE on `users`: the database cascades to every table with a user_id, in one
    transaction, so it either all goes or nothing does. The sign-in rows are keyed by
    email instead (a link can be requested before an account exists), so they go here.

    Automatic renewal is ended at the payment provider first. If that fails the error goes
    up and nothing is deleted: better an account that is still there than a card that keeps
    being charged for one that isn't.
    """
    if confirm_email.strip().lower() != user.email:
        raise ConfirmationMismatchError
    stop_renewal_for_deletion(db, provider, user)
    user_id, email = user.id, user.email
    db.execute(delete(LoginToken).where(LoginToken.email == email))
    db.execute(delete(NoAccountNotice).where(NoAccountNotice.email == email))
    db.execute(delete(User).where(User.id == user_id))
    db.commit()
    logger.info("Account %s deleted by its owner", user_id)  # never the address

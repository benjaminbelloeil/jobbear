"""Email people before automatic renewal charges their card.

The scheduler runs `send_renewal_reminders` every hour. A renewal is due for a reminder
when its next charge is at most REMIND_DAYS away and nobody was told about that charge yet.
Seven days leaves two spare days for failed sends before the five that Mexican consumer law
asks for (LFPC, article 76 Bis).

`pass_renewals.reminded_for` holds the charge date the last reminder was about, not just
"yes": the next period has another date, so it gets its own reminder without resetting
anything.
"""

import logging
from datetime import datetime, timedelta

from sqlalchemy import ColumnElement, and_, or_, select
from sqlalchemy.orm import Session

from app.config import Settings
from app.integrations.mailer import EmailNotSentError, send_renewal_reminder
from app.models import PassRenewal, User
from app.services.billing import PASS_DAYS, PassKind

logger = logging.getLogger(__name__)

REMIND_DAYS = 7
# The provider may report the same charge a little earlier or later. Only a move of more
# than this counts as another charge that needs its own reminder.
SAME_CHARGE = timedelta(days=1)


def _due(now: datetime) -> ColumnElement[bool]:
    charge = PassRenewal.next_charge_at
    return and_(
        PassRenewal.ended_at.is_(None),
        PassRenewal.cancel_at_period_end.is_(False),
        PassRenewal.payment_failed.is_(False),
        charge > now,
        charge <= now + timedelta(days=REMIND_DAYS),
        or_(
            PassRenewal.reminded_for.is_(None),
            PassRenewal.reminded_for < charge - SAME_CHARGE,
            PassRenewal.reminded_for > charge + SAME_CHARGE,
        ),
    )


def send_renewal_reminders(db: Session, settings: Settings, now: datetime) -> int:
    """Send every reminder that is due. Returns how many went out.

    Each one is its own transaction, with the row locked and checked again just before
    sending: someone who cancelled a second ago isn't told they'll be charged. A failed send
    is logged and left unmarked, so the next run tries again, and the others still go out.

    The email is sent before the row is marked. A crash in between means a second try, never
    a missed reminder, and the mailer's idempotency key stops the second copy.
    """
    sent = 0
    ids = db.scalars(select(PassRenewal.id).where(_due(now)).order_by(PassRenewal.next_charge_at))
    for renewal_id in ids.all():
        row = db.execute(
            select(PassRenewal, User.email)
            .join(User, User.id == PassRenewal.user_id)
            .where(PassRenewal.id == renewal_id, _due(now))
            .with_for_update(of=PassRenewal, skip_locked=True)
            .execution_options(populate_existing=True)
        ).one_or_none()
        if row is None:  # cancelled, charged or deleted since the list was read
            db.rollback()
            continue
        renewal, email = row
        assert renewal.next_charge_at is not None  # _due compares it, so it can't be NULL
        try:
            send_renewal_reminder(
                settings,
                email,
                days=PASS_DAYS[PassKind(renewal.kind)],
                amount=renewal.amount,
                currency=renewal.currency,
                charge_at=renewal.next_charge_at,
                key=f"renewal-{renewal.id}-{renewal.next_charge_at:%Y-%m-%d}",
            )
        except EmailNotSentError as e:
            db.rollback()
            # The address stays out of the log; the id is enough to find the row.
            logger.error("Renewal reminder %s not sent, will retry: %s", renewal_id, e)
            continue
        renewal.reminded_for = renewal.next_charge_at
        db.commit()
        sent += 1
    return sent

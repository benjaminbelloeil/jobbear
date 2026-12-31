"""which mailbox an email was forwarded from

Revision ID: e8a3c7d9f524
Revises: d7f2b6c8e413
Create Date: 2026-12-30 20:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "e8a3c7d9f524"
down_revision: str | None = "d7f2b6c8e413"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("emails", sa.Column("forwarded_from", sa.String(10), nullable=True))
    # Emails from before don't say that they were forwards. An ID made by Outlook nearly always
    # means one: hiring tools make their own.
    op.execute(
        "UPDATE emails SET forwarded_from = 'outlook' "
        "WHERE lower(message_id) LIKE '%.outlook.com>' OR lower(message_id) LIKE '%.outlook.com'"
    )


def downgrade() -> None:
    op.drop_column("emails", "forwarded_from")

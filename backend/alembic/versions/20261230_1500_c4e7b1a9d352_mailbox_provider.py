"""which provider a connected mailbox belongs to

Revision ID: c4e7b1a9d352
Revises: a8d25e0c6b13
Create Date: 2026-12-30 15:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "c4e7b1a9d352"
down_revision: str | None = "a8d25e0c6b13"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Everyone connected so far uses Gmail.
    op.add_column(
        "mailbox_connections",
        sa.Column("provider", sa.String(10), server_default="gmail", nullable=False),
    )


def downgrade() -> None:
    # The keys of the others mean nothing to the version before.
    op.execute("DELETE FROM mailbox_connections WHERE provider <> 'gmail'")
    op.drop_column("mailbox_connections", "provider")

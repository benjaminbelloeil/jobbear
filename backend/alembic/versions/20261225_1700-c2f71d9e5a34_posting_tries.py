"""count how often a missing job description was looked for

Revision ID: c2f71d9e5a34
Revises: b8e26a4c0d53
Create Date: 2026-12-25 17:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "c2f71d9e5a34"
down_revision: str | None = "b8e26a4c0d53"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "applications",
        sa.Column("posting_tries", sa.SmallInteger(), server_default="0", nullable=False),
    )


def downgrade() -> None:
    op.drop_column("applications", "posting_tries")

"""renewal reminders

Revision ID: a91d3f60c7e4
Revises: e7a2c95b1d48
Create Date: 2026-12-22 20:00:00.000000

pass_renewals.reminded_for: the charge date the last reminder email was about.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a91d3f60c7e4"
down_revision: str | None = "e7a2c95b1d48"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "pass_renewals", sa.Column("reminded_for", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("pass_renewals", "reminded_for")

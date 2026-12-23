"""posting text

Revision ID: f3c86d1ab274
Revises: e7b2c40d9a15
Create Date: 2026-12-23 03:00:00.000000

applications.posting_text, posting_saved_at: the job description, kept after the listing closes.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "f3c86d1ab274"
down_revision: str | None = "e7b2c40d9a15"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("applications", sa.Column("posting_text", sa.Text(), nullable=True))
    op.add_column(
        "applications", sa.Column("posting_saved_at", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("applications", "posting_saved_at")
    op.drop_column("applications", "posting_text")

"""no account notices

Revision ID: 3ede90616d39
Revises: 0c81b27e38dc
Create Date: 2026-12-17 16:00:00.000000

One row per "there's no JobBear account for this email" notice sent by the sign-in form, so
those notices can be limited per address and per hour like sign-in links (login_tokens).
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "3ede90616d39"
down_revision: str | None = "0c81b27e38dc"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "no_account_notices",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("email", sa.String(length=320), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_no_account_notices_email", "no_account_notices", ["email"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_no_account_notices_email", table_name="no_account_notices")
    op.drop_table("no_account_notices")

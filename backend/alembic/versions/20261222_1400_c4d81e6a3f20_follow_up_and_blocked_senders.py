"""user settings: follow-up days and blocked senders

Revision ID: c4d81e6a3f20
Revises: 7b1f4c2e9a55
Create Date: 2026-12-22 14:00:00.000000

follow_up_after_days: NULL = not chosen, the app's default applies.
blocked_senders: never NULL; an empty list blocks nobody.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "c4d81e6a3f20"
down_revision: str | None = "7b1f4c2e9a55"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("preferences", sa.Column("follow_up_after_days", sa.Integer(), nullable=True))
    op.add_column(
        "preferences",
        sa.Column(
            "blocked_senders",
            postgresql.ARRAY(sa.Text()),
            server_default=sa.text("'{}'"),
            nullable=False,
        ),
    )
    op.create_check_constraint(
        "ck_follow_up_after_days", "preferences", "follow_up_after_days BETWEEN 3 AND 60"
    )


def downgrade() -> None:
    op.drop_constraint("ck_follow_up_after_days", "preferences", type_="check")
    op.drop_column("preferences", "blocked_senders")
    op.drop_column("preferences", "follow_up_after_days")

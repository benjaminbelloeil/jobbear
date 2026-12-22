"""user settings: name, ghosting days, auto-update confidence

Revision ID: 7b1f4c2e9a55
Revises: 3ede90616d39
Create Date: 2026-12-22 10:00:00.000000

Per-user values for what used to be .env only. NULL = not chosen: the server default applies.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "7b1f4c2e9a55"
down_revision: str | None = "3ede90616d39"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("name", sa.String(length=100), nullable=True))
    op.add_column("preferences", sa.Column("ghosted_after_days", sa.Integer(), nullable=True))
    op.add_column("preferences", sa.Column("auto_update_above", sa.Integer(), nullable=True))
    op.create_check_constraint(
        "ck_ghosted_after_days", "preferences", "ghosted_after_days BETWEEN 7 AND 90"
    )
    op.create_check_constraint(
        "ck_auto_update_above", "preferences", "auto_update_above BETWEEN 50 AND 99"
    )


def downgrade() -> None:
    op.drop_constraint("ck_auto_update_above", "preferences", type_="check")
    op.drop_constraint("ck_ghosted_after_days", "preferences", type_="check")
    op.drop_column("preferences", "auto_update_above")
    op.drop_column("preferences", "ghosted_after_days")
    op.drop_column("users", "name")

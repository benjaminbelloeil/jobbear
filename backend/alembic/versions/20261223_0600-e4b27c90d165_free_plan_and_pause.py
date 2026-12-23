"""free plan and pause

Revision ID: e4b27c90d165
Revises: c7e41f08ab52
Create Date: 2026-12-23 06:00:00.000000

A new account no longer gets its trial at sign-up: it starts when the user asks for it
(users.trial_started_at). Accounts that already have one keep it. users.paused_at and
pass_purchases.pauses_used let a Season Pass be paused.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "e4b27c90d165"
down_revision: str | None = "c7e41f08ab52"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("trial_started_at", sa.DateTime(timezone=True)))
    op.add_column("users", sa.Column("paused_at", sa.DateTime(timezone=True)))
    op.add_column(
        "pass_purchases",
        sa.Column("pauses_used", sa.Integer(), server_default=sa.text("0"), nullable=False),
    )
    # Everyone so far got the trial at sign-up, so theirs has been used.
    op.execute("UPDATE users SET trial_started_at = trial_ends_at - interval '7 days'")
    op.alter_column("users", "trial_ends_at", server_default=sa.text("now()"))


def downgrade() -> None:
    op.alter_column("users", "trial_ends_at", server_default=sa.text("now() + interval '7 days'"))
    op.drop_column("pass_purchases", "pauses_used")
    op.drop_column("users", "paused_at")
    op.drop_column("users", "trial_started_at")

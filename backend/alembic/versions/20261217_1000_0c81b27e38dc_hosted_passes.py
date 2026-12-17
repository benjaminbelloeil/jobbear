"""hosted passes

Revision ID: 0c81b27e38dc
Revises: 096612eb8ed3
Create Date: 2026-12-17 10:00:00

Trial and paid passes (6.8f, services/billing.py).

- users.trial_ends_at: NOT NULL with a server default of now() + 7 days. Postgres fills
  the existing rows with that default as the column is added, so every account that already
  exists starts a fresh 7-day trial today rather than being locked out the moment billing
  is switched on. (now() is the transaction's start time, so all of them get the same end.)
- users.pass_ends_at: NULL until a first pass is bought.
- pass_purchases: one row per paid order, unique on (provider, provider_order_id) so a
  retried webhook can't record the same order twice.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0c81b27e38dc"
down_revision: str | None = "096612eb8ed3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "trial_ends_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now() + interval '7 days'"),
            nullable=False,
        ),
    )
    op.add_column("users", sa.Column("pass_ends_at", sa.DateTime(timezone=True), nullable=True))

    op.create_table(
        "pass_purchases",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("provider", sa.String(length=20), nullable=False),
        sa.Column("provider_order_id", sa.String(length=100), nullable=False),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("days", sa.Integer(), nullable=False),
        sa.Column("amount", sa.Integer(), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("refunded_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_pass_purchases_user_id", "pass_purchases", ["user_id"])
    op.create_index(
        "uq_pass_purchases_order",
        "pass_purchases",
        ["provider", "provider_order_id"],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index("uq_pass_purchases_order", table_name="pass_purchases")
    op.drop_index("ix_pass_purchases_user_id", table_name="pass_purchases")
    op.drop_table("pass_purchases")
    op.drop_column("users", "pass_ends_at")
    op.drop_column("users", "trial_ends_at")

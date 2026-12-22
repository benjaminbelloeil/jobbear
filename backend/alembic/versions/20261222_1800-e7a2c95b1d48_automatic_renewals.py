"""automatic renewals

Revision ID: e7a2c95b1d48
Revises: c4d81e6a3f20
Create Date: 2026-12-22 18:00:00.000000

pass_renewals: our copy of a user's subscription at the payment provider.
pass_purchases.automatic: was this pass charged by a renewal, or bought by hand?
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "e7a2c95b1d48"
down_revision: str | None = "c4d81e6a3f20"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "pass_renewals",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("provider", sa.String(length=20), nullable=False),
        sa.Column("provider_subscription_id", sa.String(length=100), nullable=False),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("amount", sa.Integer(), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("next_charge_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "cancel_at_period_end", sa.Boolean(), server_default=sa.text("false"), nullable=False
        ),
        sa.Column("payment_failed", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("provider_updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_pass_renewals_user_id", "pass_renewals", ["user_id"])
    op.create_index(
        "uq_pass_renewals_subscription",
        "pass_renewals",
        ["provider", "provider_subscription_id"],
        unique=True,
    )
    op.create_index(
        "uq_pass_renewals_one_live",
        "pass_renewals",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("ended_at IS NULL"),
    )
    op.add_column(
        "pass_purchases",
        sa.Column("automatic", sa.Boolean(), server_default=sa.text("false"), nullable=False),
    )


def downgrade() -> None:
    op.drop_column("pass_purchases", "automatic")
    op.drop_table("pass_renewals")

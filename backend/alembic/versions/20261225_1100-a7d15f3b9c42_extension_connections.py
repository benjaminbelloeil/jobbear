"""browser extension connections

Revision ID: a7d15f3b9c42
Revises: f6c04e2a8b71
Create Date: 2026-12-25 11:00:00.000000

extension_connections: which browsers' JobBear extension may save jobs to an account. Only a
hash of the extension's key is kept.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a7d15f3b9c42"
down_revision: str | None = "f6c04e2a8b71"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "extension_connections",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("key_hash", sa.String(length=64), nullable=False, unique=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    )
    op.create_index("ix_extension_connections_user_id", "extension_connections", ["user_id"])


def downgrade() -> None:
    op.drop_table("extension_connections")

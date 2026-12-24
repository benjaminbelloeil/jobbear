"""google sign in

Revision ID: f5c38da1e276
Revises: e4b27c90d165
Create Date: 2026-12-23 20:00:00.000000

users.google_sub: Google's permanent id for the person's Google account. NULL for anyone who
only signs in by email link.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "f5c38da1e276"
down_revision: str | None = "e4b27c90d165"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("google_sub", sa.String(length=255)))
    op.create_index("uq_users_google_sub", "users", ["google_sub"], unique=True)


def downgrade() -> None:
    op.drop_index("uq_users_google_sub", table_name="users")
    op.drop_column("users", "google_sub")

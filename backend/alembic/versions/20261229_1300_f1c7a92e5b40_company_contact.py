"""remember where to write to a company

Revision ID: f1c7a92e5b40
Revises: e6b94c1d7f28
Create Date: 2026-12-29 13:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "f1c7a92e5b40"
down_revision: str | None = "e6b94c1d7f28"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("companies", sa.Column("contact_email", sa.String(320), nullable=True))
    op.add_column("companies", sa.Column("contact_page", sa.String(1000), nullable=True))
    op.add_column(
        "companies", sa.Column("contact_searched_at", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("companies", "contact_searched_at")
    op.drop_column("companies", "contact_page")
    op.drop_column("companies", "contact_email")

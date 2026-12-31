"""remember that a company has no address to write to, and the follow-up before each email

Revision ID: a3f9d1c5e726
Revises: e8a3c7d9f524
Create Date: 2026-12-31 10:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a3f9d1c5e726"
down_revision: str | None = "e8a3c7d9f524"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "companies",
        sa.Column("no_contact_email", sa.Boolean(), server_default=sa.false(), nullable=False),
    )
    op.add_column("sent_emails", sa.Column("followed_up_before", sa.DateTime(timezone=True)))


def downgrade() -> None:
    op.drop_column("sent_emails", "followed_up_before")
    op.drop_column("companies", "no_contact_email")

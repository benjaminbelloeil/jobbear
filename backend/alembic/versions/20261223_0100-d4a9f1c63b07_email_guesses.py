"""email guesses

Revision ID: d4a9f1c63b07
Revises: c3d81e5f90a2
Create Date: 2026-12-23 01:00:00.000000

emails.company_guess, position_guess, location_guess: what the AI read in the email, to fill in
a new application.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "d4a9f1c63b07"
down_revision: str | None = "c3d81e5f90a2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("emails", sa.Column("company_guess", sa.String(length=200), nullable=True))
    op.add_column("emails", sa.Column("position_guess", sa.String(length=300), nullable=True))
    op.add_column("emails", sa.Column("location_guess", sa.String(length=200), nullable=True))


def downgrade() -> None:
    op.drop_column("emails", "location_guess")
    op.drop_column("emails", "position_guess")
    op.drop_column("emails", "company_guess")

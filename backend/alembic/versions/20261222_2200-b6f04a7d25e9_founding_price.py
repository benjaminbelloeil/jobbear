"""founding price

Revision ID: b6f04a7d25e9
Revises: a91d3f60c7e4
Create Date: 2026-12-22 22:00:00.000000

pass_purchases.founding: this pass was sold at the founding price and holds one of its spots.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "b6f04a7d25e9"
down_revision: str | None = "a91d3f60c7e4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "pass_purchases",
        sa.Column("founding", sa.Boolean(), server_default=sa.text("false"), nullable=False),
    )


def downgrade() -> None:
    op.drop_column("pass_purchases", "founding")

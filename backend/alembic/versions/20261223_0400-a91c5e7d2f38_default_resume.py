"""default resume

Revision ID: a91c5e7d2f38
Revises: f3c86d1ab274
Create Date: 2026-12-23 04:00:00.000000

resumes.is_default: the version new applications get by themselves, at most one per user.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "a91c5e7d2f38"
down_revision: str | None = "f3c86d1ab274"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "resumes",
        sa.Column("is_default", sa.Boolean(), server_default=sa.text("false"), nullable=False),
    )
    # Someone with a single version has only one possible default. With more, they choose.
    op.execute(
        "UPDATE resumes SET is_default = true WHERE user_id IN "
        "(SELECT user_id FROM resumes GROUP BY user_id HAVING count(*) = 1)"
    )
    op.create_index(
        "uq_resumes_one_default",
        "resumes",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("is_default"),
    )


def downgrade() -> None:
    op.drop_index("uq_resumes_one_default", table_name="resumes")
    op.drop_column("resumes", "is_default")

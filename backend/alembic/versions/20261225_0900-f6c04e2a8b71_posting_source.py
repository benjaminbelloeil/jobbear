"""where a job description was found

Revision ID: f6c04e2a8b71
Revises: e5b93d1f7a60
Create Date: 2026-12-25 09:00:00.000000

applications.posting_source_url: the job on the company's own job board that JobBear took the
description from. NULL = pasted, or read from the application's own link, as for every row
from before this.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "f6c04e2a8b71"
down_revision: str | None = "e5b93d1f7a60"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "applications", sa.Column("posting_source_url", sa.String(length=1000), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("applications", "posting_source_url")

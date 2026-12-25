"""the user's time zone

Revision ID: d2f7a81c4e36
Revises: b83d5f0e6c21
Create Date: 2026-12-24 17:00:00.000000

preferences.time_zone: an IANA name such as "America/Mexico_City", sent by the browser.
NULL = not known yet; times without a zone are then read as UTC, as before.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "d2f7a81c4e36"
down_revision: str | None = "b83d5f0e6c21"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("preferences", sa.Column("time_zone", sa.String(length=64), nullable=True))


def downgrade() -> None:
    op.drop_column("preferences", "time_zone")

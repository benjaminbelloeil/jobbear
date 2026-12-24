"""undo a status change

Revision ID: b83d5f0e6c21
Revises: f5c38da1e276
Create Date: 2026-12-24 15:00:00.000000

status_events.undoes_id: the change this row undoes. Unique, so a change is undone once.
date_doubt gains UNDONE: a date on the calendar whose email turned out to be read wrong.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "b83d5f0e6c21"
down_revision: str | None = "f5c38da1e276"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("status_events", sa.Column("undoes_id", sa.Integer()))
    op.create_foreign_key(
        "status_events_undoes_id_fkey",
        "status_events",
        "status_events",
        ["undoes_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_unique_constraint("status_events_undoes_id_key", "status_events", ["undoes_id"])
    op.execute("ALTER TYPE date_doubt ADD VALUE IF NOT EXISTS 'UNDONE'")


def downgrade() -> None:
    # Postgres can't take a value out of an enum, so 'UNDONE' stays and nothing uses it.
    op.execute("UPDATE calendar_events SET doubt = 'UNCLEAR_DAY' WHERE doubt = 'UNDONE'")
    op.drop_constraint("status_events_undoes_id_key", "status_events", type_="unique")
    op.drop_constraint("status_events_undoes_id_fkey", "status_events", type_="foreignkey")
    op.drop_column("status_events", "undoes_id")

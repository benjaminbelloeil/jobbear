"""a next step for applications that still have to be finished

Revision ID: d4a83f6b1e57
Revises: c2f71d9e5a34
Create Date: 2026-12-26 12:00:00.000000

next_action gains FINISH_APPLICATION, and calendar_event_kind gains APPLICATION: the deadline
for finishing one.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "d4a83f6b1e57"
down_revision: str | None = "c2f71d9e5a34"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("ALTER TYPE next_action ADD VALUE IF NOT EXISTS 'FINISH_APPLICATION'")
    op.execute("ALTER TYPE calendar_event_kind ADD VALUE IF NOT EXISTS 'APPLICATION'")


def downgrade() -> None:
    # Postgres can't take a value out of an enum, so both stay and nothing uses them.
    op.execute(
        "UPDATE applications SET next_action = 'WAITING' WHERE next_action = 'FINISH_APPLICATION'"
    )
    op.execute("DELETE FROM calendar_events WHERE kind = 'APPLICATION'")

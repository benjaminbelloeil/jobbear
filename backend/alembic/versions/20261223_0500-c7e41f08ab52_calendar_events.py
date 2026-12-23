"""calendar events

Revision ID: c7e41f08ab52
Revises: a91c5e7d2f38
Create Date: 2026-12-23 05:00:00.000000

calendar_events: interviews and deadlines found in emails. emails.invites: what an email's
calendar invites say, kept because the files themselves are not.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "c7e41f08ab52"
down_revision: str | None = "a91c5e7d2f38"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ENUMS = ("calendar_event_kind", "calendar_event_state", "date_doubt")


def upgrade() -> None:
    op.add_column(
        "emails",
        sa.Column("invites", postgresql.JSONB(), server_default=sa.text("'[]'"), nullable=False),
    )
    op.create_table(
        "calendar_events",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("email_id", sa.Integer(), nullable=False),
        sa.Column(
            "kind",
            sa.Enum("INTERVIEW", "ASSESSMENT", "DECISION", name="calendar_event_kind"),
            nullable=False,
        ),
        sa.Column(
            "state",
            sa.Enum("ON_CALENDAR", "ASK", "DISMISSED", "CANCELLED", name="calendar_event_state"),
            nullable=False,
        ),
        sa.Column(
            "doubt",
            sa.Enum(
                "UNKNOWN_SENDER",
                "NO_TIME_ZONE",
                "UNCLEAR_DAY",
                "SEVERAL",
                "PAST",
                "DIFFERENT_TIME",
                name="date_doubt",
            ),
            nullable=True,
        ),
        sa.Column("title", sa.String(length=300), nullable=True),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("local_time", sa.Time(), nullable=True),
        sa.Column("quote", sa.Text(), nullable=True),
        sa.Column("ics_uid", sa.String(length=255), nullable=True),
        sa.Column("ics_sequence", sa.Integer(), server_default="0", nullable=False),
        sa.Column("replaces_id", sa.Integer(), nullable=True),
        sa.Column("cancels", sa.Boolean(), server_default="false", nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint("ends_at > starts_at", name="ck_calendar_event_ends_after_start"),
        sa.CheckConstraint(
            "starts_at IS NULL OR local_time IS NULL", name="ck_calendar_event_one_time"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["email_id"], ["emails.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["replaces_id"], ["calendar_events.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    for column in ("user_id", "email_id", "replaces_id"):
        op.create_index(f"ix_calendar_events_{column}", "calendar_events", [column])
    op.create_index(
        "uq_calendar_events_user_uid",
        "calendar_events",
        ["user_id", "ics_uid"],
        unique=True,
        postgresql_where=sa.text("replaces_id IS NULL"),
    )


def downgrade() -> None:
    op.drop_table("calendar_events")
    for name in ENUMS:
        sa.Enum(name=name).drop(op.get_bind())
    op.drop_column("emails", "invites")

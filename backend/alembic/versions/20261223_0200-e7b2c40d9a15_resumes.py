"""resumes

Revision ID: e7b2c40d9a15
Revises: d4a9f1c63b07
Create Date: 2026-12-23 02:00:00.000000

resumes: the PDFs a user uploaded. applications.resume_id: which one was sent.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "e7b2c40d9a15"
down_revision: str | None = "d4a9f1c63b07"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "resumes",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("file_name", sa.String(length=200), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("data", sa.LargeBinary(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "name", name="uq_resumes_user_name"),
    )
    op.add_column("applications", sa.Column("resume_id", sa.Integer(), nullable=True))
    op.create_index("ix_applications_resume_id", "applications", ["resume_id"])
    op.create_foreign_key(
        "applications_resume_id_fkey",
        "applications",
        "resumes",
        ["resume_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint("applications_resume_id_fkey", "applications", type_="foreignkey")
    op.drop_index("ix_applications_resume_id", table_name="applications")
    op.drop_column("applications", "resume_id")
    op.drop_table("resumes")

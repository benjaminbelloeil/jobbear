"""users and magic links

Revision ID: 231b7e339e63
Revises: 487b3c2b07cc
Create Date: 2026-12-16 15:16:54.689824

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op
from app.config import settings

revision: str = "231b7e339e63"
down_revision: str | None = "487b3c2b07cc"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


OWNED = ("companies", "applications", "emails")


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("email", sa.String(length=320), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("uq_users_email", "users", ["email"], unique=True)
    op.create_table(
        "login_tokens",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("email", sa.String(length=320), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("token_hash"),
    )
    op.create_index("ix_login_tokens_email", "login_tokens", ["email"], unique=False)

    # The single-user install becomes the owner's account. Its email is ADMIN_EMAIL, so
    # the owner signs in with the same address as before, and everything already in the
    # database becomes theirs. Bound as a parameter, never pasted into the SQL.
    owner_email = str(settings.admin_email).strip().lower()
    owner_id = (
        op.get_bind()
        .execute(
            sa.text("INSERT INTO users (email) VALUES (:email) RETURNING id"),
            {"email": owner_email},
        )
        .scalar_one()
    )

    # Add the column empty, fill it, then require it: adding a NOT NULL column straight
    # away would fail on the rows that already exist.
    for table in (*OWNED, "preferences"):
        op.add_column(table, sa.Column("user_id", sa.Integer(), nullable=True))
        op.execute(sa.text(f"UPDATE {table} SET user_id = :owner").bindparams(owner=owner_id))
        op.alter_column(table, "user_id", nullable=False)
        op.create_foreign_key(
            f"fk_{table}_user_id", table, "users", ["user_id"], ["id"], ondelete="CASCADE"
        )
    for table in OWNED:
        op.create_index(f"ix_{table}_user_id", table, ["user_id"], unique=False)

    # Company names and Message-IDs are unique per user now, not across the server.
    op.drop_index("uq_companies_name_lower", table_name="companies")
    op.create_index(
        "uq_companies_user_name_lower",
        "companies",
        ["user_id", sa.literal_column("lower(name)")],
        unique=True,
    )
    op.drop_constraint("emails_message_id_key", "emails", type_="unique")
    op.create_unique_constraint("uq_emails_user_message", "emails", ["user_id", "message_id"])

    # Preferences: one row per user, keyed by user_id instead of the fixed id 1.
    op.drop_constraint("preferences_pkey", "preferences", type_="primary")
    op.drop_column("preferences", "id")
    op.create_primary_key("preferences_pkey", "preferences", ["user_id"])


def downgrade() -> None:
    # Back to one user: only safe while there is a single account. Other users' rows would
    # be merged into one install, so refuse instead of guessing.
    users = op.get_bind().execute(sa.text("SELECT count(*) FROM users")).scalar_one()
    if users > 1:
        raise RuntimeError("Can't downgrade: more than one user account exists.")

    op.drop_constraint("preferences_pkey", "preferences", type_="primary")
    op.add_column("preferences", sa.Column("id", sa.Integer(), nullable=True))
    op.execute("UPDATE preferences SET id = 1")
    op.alter_column("preferences", "id", nullable=False)
    op.create_primary_key("preferences_pkey", "preferences", ["id"])

    op.drop_constraint("uq_emails_user_message", "emails", type_="unique")
    op.create_unique_constraint("emails_message_id_key", "emails", ["message_id"])
    op.drop_index("uq_companies_user_name_lower", table_name="companies")
    op.create_index(
        "uq_companies_name_lower", "companies", [sa.literal_column("lower(name)")], unique=True
    )
    for table in OWNED:
        op.drop_index(f"ix_{table}_user_id", table_name=table)
    for table in (*OWNED, "preferences"):
        op.drop_constraint(f"fk_{table}_user_id", table, type_="foreignkey")
        op.drop_column(table, "user_id")

    op.drop_index("ix_login_tokens_email", table_name="login_tokens")
    op.drop_table("login_tokens")
    op.drop_index("uq_users_email", table_name="users")
    op.drop_table("users")

"""forwarding inbox

Revision ID: 096612eb8ed3
Revises: 231b7e339e63
Create Date: 2026-12-17 00:21:36.813382

Each user gets a private forwarding address (6.8e): `inbound_token` is its random part, and the
three `forwarding_*` columns keep the latest Gmail forwarding confirmation.

Existing users have no token yet, so the column is added nullable, every row gets its own random
token, and only then is it made NOT NULL and unique. Adding it NOT NULL straight away would fail
on any database that already has users.
"""

import secrets
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "096612eb8ed3"
down_revision: str | None = "231b7e339e63"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Same alphabet and length as app.models.user.new_inbound_token, copied rather than imported:
# a migration must keep working even after the app code it was written against changes.
_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789"
_LENGTH = 12


def _token() -> str:
    return "".join(secrets.choice(_ALPHABET) for _ in range(_LENGTH))


def upgrade() -> None:
    op.add_column("users", sa.Column("inbound_token", sa.String(length=12), nullable=True))
    op.add_column("users", sa.Column("forwarding_code", sa.String(length=32), nullable=True))
    op.add_column("users", sa.Column("forwarding_link", sa.String(length=500), nullable=True))
    op.add_column(
        "users", sa.Column("forwarding_requested_at", sa.DateTime(timezone=True), nullable=True)
    )

    # One token per existing user. A collision among 60-bit tokens is practically impossible,
    # and the unique index below would stop the migration rather than let two users share one.
    connection = op.get_bind()
    user_ids = connection.execute(sa.text("SELECT id FROM users")).scalars().all()
    for user_id in user_ids:
        connection.execute(
            sa.text("UPDATE users SET inbound_token = :token WHERE id = :id"),
            {"token": _token(), "id": user_id},
        )

    op.alter_column("users", "inbound_token", nullable=False)
    op.create_index("uq_users_inbound_token", "users", ["inbound_token"], unique=True)


def downgrade() -> None:
    op.drop_index("uq_users_inbound_token", table_name="users")
    op.drop_column("users", "forwarding_requested_at")
    op.drop_column("users", "forwarding_link")
    op.drop_column("users", "forwarding_code")
    op.drop_column("users", "inbound_token")

"""a user can connect several mailboxes

Revision ID: d7f2b6c8e413
Revises: c4e7b1a9d352
Create Date: 2026-12-30 19:00:00.000000
"""

from collections.abc import Sequence

from alembic import op

revision: str = "d7f2b6c8e413"
down_revision: str | None = "c4e7b1a9d352"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # The user was the primary key, so there could be only one mailbox each.
    op.drop_constraint("mailbox_connections_pkey", "mailbox_connections", type_="primary")
    # SERIAL also numbers the rows that are already there.
    op.execute("ALTER TABLE mailbox_connections ADD COLUMN id SERIAL PRIMARY KEY")
    op.create_unique_constraint(
        "uq_mailbox_connections_address", "mailbox_connections", ["user_id", "provider", "email"]
    )


def downgrade() -> None:
    # Back to one each: the newest.
    op.execute(
        "DELETE FROM mailbox_connections AS old USING mailbox_connections AS new "
        "WHERE old.user_id = new.user_id AND old.id < new.id"
    )
    op.drop_constraint("uq_mailbox_connections_address", "mailbox_connections", type_="unique")
    op.drop_column("mailbox_connections", "id")
    op.create_primary_key("mailbox_connections_pkey", "mailbox_connections", ["user_id"])

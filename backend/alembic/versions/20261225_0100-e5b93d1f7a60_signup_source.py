"""which link a new account came from

Revision ID: e5b93d1f7a60
Revises: d2f7a81c4e36
Create Date: 2026-12-25 01:00:00.000000

users.signup_source: the tag of the JobBear link they arrived by, such as "reddit"
(jobbear.org/?from=reddit). login_tokens carries it from asking for the sign-in link to using
it. NULL = no tag, as for every account from before this.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "e5b93d1f7a60"
down_revision: str | None = "d2f7a81c4e36"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("signup_source", sa.String(length=40), nullable=True))
    op.add_column("login_tokens", sa.Column("signup_source", sa.String(length=40), nullable=True))


def downgrade() -> None:
    op.drop_column("login_tokens", "signup_source")
    op.drop_column("users", "signup_source")

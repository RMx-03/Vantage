"""add the companies each user follows

Revision ID: 20261227_0009
Revises: 20261129_0008
Create Date: 2026-12-27 00:00:00.000000+00:00
"""

import os
import re
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "20261227_0009"
down_revision: Union[str, None] = "20261129_0008"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SCHEMA = "vantage_app"


def _runtime_role() -> str | None:
    role = os.environ.get("VANTAGE_RUNTIME_DB_ROLE", "").strip()
    if not role:
        return None
    if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", role) is None:
        raise RuntimeError(
            "VANTAGE_RUNTIME_DB_ROLE is not a valid PostgreSQL role name"
        )
    return role


def upgrade() -> None:
    # Additive only: a new table, so the running release is unaffected.
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.create_table(
        "watchlist_symbols",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("symbol", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("user_id", "symbol", name="watchlist_symbols_pkey"),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["vantage_auth.users.public_id"],
            name="watchlist_symbols_user_id_fkey",
            ondelete="CASCADE",
        ),
        schema=_SCHEMA,
    )
    op.execute(f"REVOKE ALL ON TABLE {_SCHEMA}.watchlist_symbols FROM PUBLIC")
    role = _runtime_role()
    if role:
        op.execute(
            f"GRANT SELECT, INSERT, DELETE ON TABLE {_SCHEMA}.watchlist_symbols "
            f'TO "{role}"'
        )


def downgrade() -> None:
    """Drop the table, discarding every watchlist. Never run this in production."""
    op.drop_table("watchlist_symbols", schema=_SCHEMA)

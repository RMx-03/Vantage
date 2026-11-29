"""allow one running experiment per owner, enforced by the database

Revision ID: 20261129_0008
Revises: 20261122_0007
Create Date: 2026-11-29 00:00:00.000000+00:00
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "20261129_0008"
down_revision: Union[str, None] = "20261122_0007"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SCHEMA = "vantage_app"
_INDEX = "ux_experiments_one_running_per_owner"


def upgrade() -> None:
    # A race before this index could leave two running rows; keep the newest.
    op.execute(
        f"""
        UPDATE {_SCHEMA}.experiments AS e
        SET status = 'failed', research_status = 'failed',
            completed_at = GREATEST(now(), e.started_at),
            error_code = 'EXPERIMENT_INTERRUPTED',
            error_message_safe = 'The experiment was interrupted by a restart. '
                                 'Run it again.'
        WHERE e.status = 'running' AND EXISTS (
            SELECT 1 FROM {_SCHEMA}.experiments AS newer
            WHERE newer.user_id = e.user_id AND newer.status = 'running'
              AND newer.id > e.id
        )
        """
    )
    op.create_index(
        _INDEX,
        "experiments",
        ["user_id"],
        unique=True,
        schema=_SCHEMA,
        postgresql_where=sa.text("status = 'running'"),
    )


def downgrade() -> None:
    op.drop_index(_INDEX, table_name="experiments", schema=_SCHEMA)

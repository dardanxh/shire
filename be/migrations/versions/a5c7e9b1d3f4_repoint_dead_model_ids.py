"""repoint saved model IDs that no longer resolve

Revision ID: a5c7e9b1d3f4
Revises: f3b5d7f9a1c2
Create Date: 2026-10-29 15:40:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'a5c7e9b1d3f4'
down_revision: Union[str, Sequence[str], None] = 'f3b5d7f9a1c2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


# `claude-opus-5` stopped resolving in the CLI ("There's an issue with the selected model"), and
# `claude-opus-4-8` isn't available to the account; `claude-sonnet-5` still works but is the same
# family-only form, so it moves to the full ID too. Only settings that pick the model for future
# runs are touched — prompt run/review history keeps what actually ran.
_REPOINT = {
    'claude-opus-5': 'claude-opus-5-5',
    'claude-sonnet-5': 'claude-sonnet-5-5',
    'claude-opus-4-8': 'opus',
}
_COLUMNS = (
    ('ai_actions', 'model'),
    ('custom_hobits', 'model'),
    ('hobit_configs', 'model'),
    ('engine_config', 'model'),
    ('engine_config', 'light_model'),
)


def upgrade() -> None:
    """Upgrade schema."""
    for table, column in _COLUMNS:
        for old, new in _REPOINT.items():
            op.execute(
                sa.text(f"UPDATE {table} SET {column} = :new WHERE {column} = :old")
                .bindparams(old=old, new=new)
            )


def downgrade() -> None:
    """Downgrade schema."""
    # Deliberately a no-op: putting the dead IDs back would only break runs again.

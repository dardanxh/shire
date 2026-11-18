"""give open todos without a reminder the built-in 09:00 / 12:00 / 15:00 Berlin reminders

Revision ID: c8e0a2b4d6f8
Revises: b7d9f1a3c5e7
Create Date: 2026-11-18 10:30:00.000000

"""
from datetime import UTC, datetime, timedelta
from typing import Sequence, Union
from zoneinfo import ZoneInfo

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'c8e0a2b4d6f8'
down_revision: Union[str, Sequence[str], None] = 'b7d9f1a3c5e7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


# Copied, not imported: a migration must keep meaning what it meant when it was written.
_SCHEDULE = "cron:0 9,12,15 * * *"
_TZ = "Europe/Berlin"
_HOURS = (9, 12, 15)


def _next_slot(now: datetime) -> datetime:
    local = now.astimezone(ZoneInfo(_TZ))
    for day in range(2):
        date = (local + timedelta(days=day)).date()
        for hour in _HOURS:
            slot = datetime(date.year, date.month, date.day, hour, tzinfo=ZoneInfo(_TZ))
            if slot > local:
                return slot.astimezone(UTC)
    raise AssertionError("unreachable")


def upgrade() -> None:
    """Upgrade schema."""
    op.get_bind().execute(
        sa.text(
            "UPDATE todos SET remind_schedule = :schedule, timezone = :tz, remind_at = :at "
            "WHERE status <> 'done' AND remind_at IS NULL AND remind_schedule IS NULL"
        ),
        {"schedule": _SCHEDULE, "tz": _TZ, "at": _next_slot(datetime.now(UTC))},
    )


def downgrade() -> None:
    """Downgrade schema."""
    # Deliberately a no-op: which todos had no reminder before isn't recorded, and turning off
    # reminders someone has since come to rely on would be worse than leaving them on.

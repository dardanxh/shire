"""todos, their pasted images, and the reminder notification queue

Revision ID: b7d9f1a3c5e7
Revises: a5c7e9b1d3f4
Create Date: 2026-11-18 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b7d9f1a3c5e7'
down_revision: Union[str, Sequence[str], None] = 'a5c7e9b1d3f4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('todos',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('title', sa.String(length=200), nullable=False),
    sa.Column('description', sa.Text(), nullable=False),
    sa.Column('status', sa.String(length=16), nullable=False),
    sa.Column('priority', sa.String(length=8), nullable=False),
    sa.Column('due_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('completed_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('remind_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('remind_schedule', sa.String(length=200), nullable=True),
    sa.Column('timezone', sa.String(length=64), nullable=False),
    sa.Column('capture_text', sa.Text(), nullable=True),
    sa.Column('capture_job_id', sa.Uuid(), nullable=True),
    sa.Column('capture_error', sa.Text(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint("status IN ('draft', 'open', 'in_progress', 'done')", name='ck_todos_status'),
    sa.CheckConstraint("priority IN ('low', 'medium', 'high', 'urgent')", name='ck_todos_priority'),
    sa.ForeignKeyConstraint(['capture_job_id'], ['jobs.id'], ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_todos_remind_at', 'todos', ['remind_at'], unique=False)

    op.create_table('todo_attachments',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('todo_id', sa.Uuid(), nullable=False),
    sa.Column('filename', sa.String(length=255), nullable=False),
    sa.Column('content_type', sa.String(length=64), nullable=False),
    sa.Column('size', sa.Integer(), nullable=False),
    sa.Column('stored_name', sa.String(length=64), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['todo_id'], ['todos.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_todo_attachments_todo_id'), 'todo_attachments', ['todo_id'], unique=False)

    op.create_table('todo_notifications',
    sa.Column('id', sa.Uuid(), nullable=False),
    sa.Column('todo_id', sa.Uuid(), nullable=False),
    sa.Column('fired_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('delivered_at', sa.DateTime(timezone=True), nullable=True),
    sa.ForeignKeyConstraint(['todo_id'], ['todos.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_todo_notifications_todo_id'), 'todo_notifications', ['todo_id'], unique=False)
    op.create_index('ix_todo_notifications_undelivered', 'todo_notifications', ['delivered_at'], unique=False)


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index('ix_todo_notifications_undelivered', table_name='todo_notifications')
    op.drop_index(op.f('ix_todo_notifications_todo_id'), table_name='todo_notifications')
    op.drop_table('todo_notifications')
    op.drop_index(op.f('ix_todo_attachments_todo_id'), table_name='todo_attachments')
    op.drop_table('todo_attachments')
    op.drop_index('ix_todos_remind_at', table_name='todos')
    op.drop_table('todos')

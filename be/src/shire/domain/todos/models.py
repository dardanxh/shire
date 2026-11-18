"""SQLAlchemy ORM entities for todos: the todo itself, its pasted images, and the queue of
reminder notifications the browser picks up.

A todo starts as a `draft` when it comes from the capture box: the raw text and images are kept
on the row while a Claude job writes the title and description, so a failed parse never loses
anything. `remind_at` is the *next* reminder; a recurring one is moved forward each time it fires.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from shire.core.db import Base


class TodoRow(Base):
    __tablename__ = "todos"
    __table_args__ = (
        CheckConstraint(
            "status IN ('draft', 'open', 'in_progress', 'done')", name="ck_todos_status"
        ),
        CheckConstraint(
            "priority IN ('low', 'medium', 'high', 'urgent')", name="ck_todos_priority"
        ),
        # The reminder ticker's scan: todos whose next reminder has passed.
        Index("ix_todos_remind_at", "remind_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(16), default="open")
    priority: Mapped[str] = mapped_column(String(8), default="medium")
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # --- the next reminder ---------------------------------------------------------------
    remind_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # None = one-off; otherwise a schedule (`daily`, `every:2h`, `cron:...`) evaluated in
    # `timezone` that moves `remind_at` forward each time it fires.
    remind_schedule: Mapped[str | None] = mapped_column(String(200), nullable=True)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")

    # --- capture (paste box → Claude) -----------------------------------------------------
    capture_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    capture_job_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("jobs.id", ondelete="SET NULL"), nullable=True
    )
    capture_error: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class TodoAttachmentRow(Base):
    """A pasted image. The bytes live on disk under `todos_root/<todo_id>/`, not in Postgres."""

    __tablename__ = "todo_attachments"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    todo_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("todos.id", ondelete="CASCADE"), index=True
    )
    filename: Mapped[str] = mapped_column(String(255))
    content_type: Mapped[str] = mapped_column(String(64))
    size: Mapped[int] = mapped_column(Integer)
    # The file name inside the todo's directory (`<id>.<ext>`), never a full path.
    stored_name: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class TodoNotificationRow(Base):
    """One fired reminder, waiting for a browser tab to show it. A queue rather than a push, so
    a reminder that fires while no Shire tab is open still pops up on the next visit."""

    __tablename__ = "todo_notifications"
    __table_args__ = (Index("ix_todo_notifications_undelivered", "delivered_at"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    todo_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("todos.id", ondelete="CASCADE"), index=True
    )
    fired_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

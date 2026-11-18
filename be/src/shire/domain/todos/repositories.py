"""Data access for todos. Entities in, entities out."""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import datetime

from sqlalchemy import case, delete, select
from sqlalchemy.orm import Session

from shire.domain.todos.models import TodoAttachmentRow, TodoNotificationRow, TodoRow

# Most pressing first: urgent → low, then the earliest due date, then the newest.
_PRIORITY_ORDER = case(
    {"urgent": 0, "high": 1, "medium": 2, "low": 3}, value=TodoRow.priority, else_=4
)


class SqlTodoRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    # --- todos ----------------------------------------------------------------------------
    def add(self, row: TodoRow) -> None:
        self._session.add(row)
        self._session.flush()  # row.id available to the caller

    def get(self, todo_id: uuid.UUID) -> TodoRow | None:
        return self._session.get(TodoRow, todo_id)

    def list(self, *, status: str | None = None, priority: str | None = None) -> list[TodoRow]:
        """A personal list, small enough to show whole (the UI groups it by due date)."""
        stmt = select(TodoRow)
        if status:
            stmt = stmt.where(TodoRow.status == status)
        if priority:
            stmt = stmt.where(TodoRow.priority == priority)
        stmt = stmt.order_by(
            _PRIORITY_ORDER, TodoRow.due_at.asc().nulls_last(), TodoRow.created_at.desc()
        )
        return list(self._session.scalars(stmt))

    def delete(self, todo_id: uuid.UUID) -> None:
        self._session.execute(delete(TodoRow).where(TodoRow.id == todo_id))

    def claim_due_reminders(self, now: datetime, limit: int = 50) -> list[TodoRow]:
        """Todos whose reminder has passed, locked with SKIP LOCKED so a second backend instance
        ticking at the same moment can never fire the same reminder twice."""
        stmt = (
            select(TodoRow)
            .where(
                TodoRow.remind_at.is_not(None),
                TodoRow.remind_at <= now,
                # Drafts too: a capture stuck waiting for the host runner still reminds.
                TodoRow.status != "done",
            )
            .order_by(TodoRow.remind_at)
            .limit(limit)
            .with_for_update(skip_locked=True)
        )
        return list(self._session.scalars(stmt))

    # --- attachments ----------------------------------------------------------------------
    def add_attachment(self, row: TodoAttachmentRow) -> None:
        self._session.add(row)
        self._session.flush()

    def get_attachment(
        self, todo_id: uuid.UUID, attachment_id: uuid.UUID
    ) -> TodoAttachmentRow | None:
        row = self._session.get(TodoAttachmentRow, attachment_id)
        return row if row is not None and row.todo_id == todo_id else None

    def attachments_for(
        self, todo_ids: list[uuid.UUID]
    ) -> dict[uuid.UUID, list[TodoAttachmentRow]]:
        if not todo_ids:
            return {}
        stmt = (
            select(TodoAttachmentRow)
            .where(TodoAttachmentRow.todo_id.in_(todo_ids))
            .order_by(TodoAttachmentRow.created_at, TodoAttachmentRow.id)
        )
        grouped: dict[uuid.UUID, list[TodoAttachmentRow]] = defaultdict(list)
        for row in self._session.scalars(stmt):
            grouped[row.todo_id].append(row)
        return grouped

    # --- notifications --------------------------------------------------------------------
    def add_notification(self, row: TodoNotificationRow) -> None:
        self._session.add(row)

    def undelivered(self) -> list[tuple[TodoNotificationRow, TodoRow]]:
        stmt = (
            select(TodoNotificationRow, TodoRow)
            .join(TodoRow, TodoRow.id == TodoNotificationRow.todo_id)
            .where(TodoNotificationRow.delivered_at.is_(None))
            .order_by(TodoNotificationRow.fired_at)
        )
        return [(n, t) for n, t in self._session.execute(stmt).all()]

    def get_notification(self, notification_id: uuid.UUID) -> TodoNotificationRow | None:
        return self._session.get(TodoNotificationRow, notification_id)

    def drop_pending_notifications(self, todo_id: uuid.UUID) -> None:
        """A done todo shouldn't still pop up a reminder that fired just before."""
        self._session.execute(
            delete(TodoNotificationRow).where(
                TodoNotificationRow.todo_id == todo_id, TodoNotificationRow.delivered_at.is_(None)
            )
        )

"""Pydantic schemas for the todos domain."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from shire.domain.todos.domain import DEFAULT_REPEAT
from shire.domain.todos.models import TodoAttachmentRow, TodoRow

TodoStatus = Literal["draft", "open", "in_progress", "done"]
TodoPriority = Literal["low", "medium", "high", "urgent"]


class _TodoFields(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=20_000)
    priority: TodoPriority = "medium"
    due_at: datetime | None = None
    # The next reminder; None = no reminder.
    remind_at: datetime | None = None
    # None/empty = one-off; else daily, weekdays, every:2h, cron:<expr>... evaluated in `timezone`.
    remind_schedule: str | None = Field(default=None, max_length=200)
    timezone: str = Field(default="UTC", max_length=64)


class CreateTodo(_TodoFields):
    # Omitted = the built-in 09:00 / 12:00 / 15:00 Berlin reminders; send null for none.
    remind_schedule: str | None = Field(default=DEFAULT_REPEAT, max_length=200)


class UpdateTodo(_TodoFields):
    """Full replacement — the form always sends every field. `draft` can't be set by hand."""

    status: Literal["open", "in_progress", "done"] = "open"


class SnoozeTodo(BaseModel):
    minutes: int = Field(ge=1, le=60 * 24 * 14)


class TodoAttachmentResult(BaseModel):
    id: uuid.UUID
    filename: str
    content_type: str
    size: int

    @classmethod
    def of(cls, row: TodoAttachmentRow) -> TodoAttachmentResult:
        return cls(id=row.id, filename=row.filename, content_type=row.content_type, size=row.size)


class TodoResult(BaseModel):
    id: uuid.UUID
    title: str
    description: str
    status: TodoStatus
    priority: TodoPriority
    due_at: datetime | None
    completed_at: datetime | None
    remind_at: datetime | None
    remind_schedule: str | None
    timezone: str
    capture_text: str | None
    capture_job_id: uuid.UUID | None
    capture_error: str | None
    attachments: list[TodoAttachmentResult]
    created_at: datetime
    updated_at: datetime

    @classmethod
    def of(cls, row: TodoRow, attachments: list[TodoAttachmentRow]) -> TodoResult:
        return cls(
            id=row.id,
            title=row.title,
            description=row.description,
            status=row.status,  # type: ignore[arg-type]
            priority=row.priority,  # type: ignore[arg-type]
            due_at=row.due_at,
            completed_at=row.completed_at,
            remind_at=row.remind_at,
            remind_schedule=row.remind_schedule,
            timezone=row.timezone,
            capture_text=row.capture_text,
            capture_job_id=row.capture_job_id,
            capture_error=row.capture_error,
            attachments=[TodoAttachmentResult.of(a) for a in attachments],
            created_at=row.created_at,
            updated_at=row.updated_at,
        )


class TodoNotificationResult(BaseModel):
    id: uuid.UUID
    todo_id: uuid.UUID
    title: str
    priority: TodoPriority
    fired_at: datetime


# --- suggestions from a report ------------------------------------------------------------

SuggestionState = Literal["pending", "accepted", "rejected"]


class TodoLink(BaseModel):
    label: str
    url: str


class CreateTodoSuggestions(BaseModel):
    """Have Claude propose todos from an AI action's latest report."""

    ai_action_id: uuid.UUID
    timezone: str = Field(default="UTC", max_length=64)


class AcceptedSuggestion(BaseModel):
    key: str = Field(max_length=64)
    # Optional overrides from the review dialog; otherwise Claude's proposal stands.
    title: str | None = Field(default=None, min_length=1, max_length=200)
    priority: TodoPriority | None = None


class AcceptTodoSuggestions(BaseModel):
    """The suggestions to turn into todos. Every other pending suggestion is rejected."""

    accept: list[AcceptedSuggestion] = Field(default_factory=list, max_length=100)


class TodoSuggestionResult(BaseModel):
    key: str
    title: str
    description: str
    priority: TodoPriority
    due_at: datetime | None
    links: list[TodoLink]
    state: SuggestionState
    todo_id: uuid.UUID | None


class TodoSuggestionBatchResult(BaseModel):
    id: uuid.UUID
    source_kind: str
    source_id: uuid.UUID | None
    source_title: str
    status: Literal["pending", "ready", "failed", "done"]
    error: str | None
    items: list[TodoSuggestionResult]
    created_at: datetime

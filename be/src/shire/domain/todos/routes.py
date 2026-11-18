"""FastAPI routes for todos. HTTP concerns only — logic lives in the service.

Static segments (`/capture`, `/notifications`) are declared before `/{todo_id}` so they aren't
swallowed by the UUID path param.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, File, Form, Response, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from shire.core.db import get_session
from shire.domain.todos.domain import MAX_IMAGE_BYTES
from shire.domain.todos.schemas import (
    CreateTodo,
    SnoozeTodo,
    TodoNotificationResult,
    TodoPriority,
    TodoResult,
    TodoStatus,
    UpdateTodo,
)
from shire.domain.todos.services import PastedImage, TodoService

router = APIRouter(prefix="/todos", tags=["todos"])


@router.get("", response_model=list[TodoResult])
def list_todos(
    status: TodoStatus | None = None,
    priority: TodoPriority | None = None,
    session: Session = Depends(get_session),
) -> list[TodoResult]:
    """Every todo, most pressing first (priority, then due date)."""
    return TodoService(session).list(status=status, priority=priority)


@router.post("", response_model=TodoResult, status_code=status.HTTP_201_CREATED)
def create_todo(body: CreateTodo, session: Session = Depends(get_session)) -> TodoResult:
    return TodoService(session).create(body)


@router.post("/capture", response_model=TodoResult, status_code=status.HTTP_201_CREATED)
def capture_todo(
    text: str = Form(default="", max_length=50_000),
    timezone: str = Form(default="UTC", max_length=64),
    use_claude: bool = Form(default=True),
    images: list[UploadFile] = File(default_factory=list),
    session: Session = Depends(get_session),
) -> TodoResult:
    """Pasted text + images → a todo. With `use_claude` (the default) it comes back as a
    `draft` that a background Claude job fills in; poll the todo until it's `open`. Sync, like
    every route here: the DB session is sync, so this runs in the threadpool."""
    pasted = [
        # One byte over the limit is enough for the service to reject it, without reading
        # an arbitrarily large upload into memory.
        PastedImage(
            filename=image.filename or "",
            content_type=image.content_type or "",
            data=image.file.read(MAX_IMAGE_BYTES + 1),
        )
        for image in images
    ]
    return TodoService(session).capture(text, pasted, tz=timezone, use_claude=use_claude)


@router.get("/notifications", response_model=list[TodoNotificationResult])
def list_todo_notifications(
    session: Session = Depends(get_session),
) -> list[TodoNotificationResult]:
    """Fired reminders no browser tab has shown yet, oldest first."""
    return TodoService(session).undelivered_notifications()


@router.post("/notifications/{notification_id}/delivered", status_code=status.HTTP_204_NO_CONTENT)
def mark_todo_notification_delivered(
    notification_id: uuid.UUID, session: Session = Depends(get_session)
) -> Response:
    TodoService(session).mark_delivered(notification_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{todo_id}", response_model=TodoResult)
def get_todo(todo_id: uuid.UUID, session: Session = Depends(get_session)) -> TodoResult:
    return TodoService(session).get(todo_id)


@router.put("/{todo_id}", response_model=TodoResult)
def update_todo(
    todo_id: uuid.UUID, body: UpdateTodo, session: Session = Depends(get_session)
) -> TodoResult:
    return TodoService(session).update(todo_id, body)


@router.delete("/{todo_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_todo(todo_id: uuid.UUID, session: Session = Depends(get_session)) -> Response:
    TodoService(session).delete(todo_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{todo_id}/done", response_model=TodoResult)
def complete_todo(todo_id: uuid.UUID, session: Session = Depends(get_session)) -> TodoResult:
    """Mark done. Clears the reminder and any notification not shown yet."""
    return TodoService(session).set_done(todo_id, True)


@router.post("/{todo_id}/reopen", response_model=TodoResult)
def reopen_todo(todo_id: uuid.UUID, session: Session = Depends(get_session)) -> TodoResult:
    return TodoService(session).set_done(todo_id, False)


@router.post("/{todo_id}/snooze", response_model=TodoResult)
def snooze_todo(
    todo_id: uuid.UUID, body: SnoozeTodo, session: Session = Depends(get_session)
) -> TodoResult:
    """Remind again in `minutes`."""
    return TodoService(session).snooze(todo_id, body.minutes)


@router.get("/{todo_id}/attachments/{attachment_id}")
def get_todo_attachment(
    todo_id: uuid.UUID, attachment_id: uuid.UUID, session: Session = Depends(get_session)
) -> FileResponse:
    path, content_type, filename = TodoService(session).attachment_file(todo_id, attachment_id)
    return FileResponse(
        path,
        media_type=content_type,
        filename=filename,
        content_disposition_type="inline",
        headers={"X-Content-Type-Options": "nosniff"},
    )

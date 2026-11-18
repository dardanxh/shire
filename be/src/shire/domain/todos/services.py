"""Todos service: CRUD, capture (paste box → a Claude job that writes the todo), reminders and
the notification queue the browser polls.

Capture runs as `todo.capture` on the host runner (scripts/host-runner.sh): it needs only `Read`
on the pasted images, but a full claude.ai login, which the Docker engine's token can't give under
an org policy that pins the login organization. The images sit in a host folder that is
bind-mounted into the backend at the same absolute path, so the host runner can read them.
The todo exists as a `draft` from the moment it's submitted, so nothing pasted is lost if the job
fails.
"""

from __future__ import annotations

import shutil
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy.orm import Session

from shire.core.exceptions import NotFoundError, ValidationError
from shire.core.schedule import ScheduleError, validate_schedule
from shire.core.settings import get_settings
from shire.domain.jobs import kinds
from shire.domain.jobs.models import JobRow
from shire.domain.jobs.services import JobService
from shire.domain.todos.domain import (
    DEFAULT_REPEAT,
    DEFAULT_REPEAT_TZ,
    MAX_IMAGES,
    AttachmentError,
    after_firing,
    build_capture_prompt,
    check_image,
    fallback_title,
    first_reminder,
    parse_capture,
    validate_repeat,
)
from shire.domain.todos.models import TodoAttachmentRow, TodoNotificationRow, TodoRow
from shire.domain.todos.repositories import SqlTodoRepository
from shire.domain.todos.schemas import (
    CreateTodo,
    TodoNotificationResult,
    TodoResult,
    UpdateTodo,
)

# Reading a handful of screenshots and writing a few lines; anything longer is stuck.
_CAPTURE_TIMEOUT_SECONDS = 300


@dataclass(frozen=True)
class PastedImage:
    filename: str
    content_type: str
    data: bytes


class TodoService:
    def __init__(self, session: Session, *, root: Path | None = None) -> None:
        self._session = session
        self._todos = SqlTodoRepository(session)
        self._jobs = JobService(session)
        self._root = root or get_settings().todos_root

    # --- reads --------------------------------------------------------------------------
    def list(self, *, status: str | None = None, priority: str | None = None) -> list[TodoResult]:
        return self._results(self._todos.list(status=status, priority=priority))

    def get(self, todo_id: uuid.UUID) -> TodoResult:
        return self._results([self._require(todo_id)])[0]

    def attachment_file(
        self, todo_id: uuid.UUID, attachment_id: uuid.UUID
    ) -> tuple[Path, str, str]:
        """(path, content_type, filename) of a pasted image."""
        row = self._todos.get_attachment(todo_id, attachment_id)
        path = self._dir(todo_id) / row.stored_name if row else None
        if row is None or path is None or not path.is_file():
            raise NotFoundError("Attachment not found")
        return path, row.content_type, row.filename

    # --- writes -------------------------------------------------------------------------
    def create(self, data: CreateTodo) -> TodoResult:
        now = datetime.now(UTC)
        row = TodoRow(status="open", created_at=now, updated_at=now)
        self._apply(row, data)
        self._todos.add(row)
        return self.get(row.id)

    def update(self, todo_id: uuid.UUID, data: UpdateTodo) -> TodoResult:
        row = self._require(todo_id)
        self._apply(row, data)
        self._set_status(row, data.status)
        row.updated_at = datetime.now(UTC)
        self._session.flush()
        return self.get(row.id)

    def delete(self, todo_id: uuid.UUID) -> None:
        row = self._require(todo_id)
        self._cancel_capture(row)
        self._todos.delete(todo_id)
        shutil.rmtree(self._dir(todo_id), ignore_errors=True)

    def set_done(self, todo_id: uuid.UUID, done: bool) -> TodoResult:
        row = self._require(todo_id)
        self._set_status(row, "done" if done else "open")
        row.updated_at = datetime.now(UTC)
        self._session.flush()
        return self.get(row.id)

    def snooze(self, todo_id: uuid.UUID, minutes: int) -> TodoResult:
        """Remind again in `minutes`. A recurring reminder resumes its schedule after that."""
        row = self._require(todo_id)
        if row.status == "done":
            raise ValidationError("This todo is done; reopen it to set a reminder.")
        now = datetime.now(UTC)
        row.remind_at = now + timedelta(minutes=minutes)
        row.updated_at = now
        self._session.flush()
        return self.get(row.id)

    # --- capture ------------------------------------------------------------------------
    def capture(
        self, text: str, images: list[PastedImage], *, tz: str, use_claude: bool = True
    ) -> TodoResult:
        """Turn pasted text + images into a todo. With Claude, it's a `draft` until the capture
        job fills it in; without, the first line becomes the title straight away."""
        text = (text or "").strip()
        if not text and not images:
            raise ValidationError("Paste some text or an image.")
        if len(images) > MAX_IMAGES:
            raise ValidationError(f"Attach at most {MAX_IMAGES} images.")
        try:
            exts = [check_image(i.content_type, len(i.data)) for i in images]
        except AttachmentError as exc:
            raise ValidationError(str(exc)) from exc
        tz = self._timezone(tz)

        now = datetime.now(UTC)
        title = fallback_title(text) if text else "Pasted image"
        row = TodoRow(
            title=title,
            description=_rest_of(text) if not use_claude else "",
            status="draft" if use_claude else "open",
            priority="medium",
            # The built-in reminders; a reminder Claude finds in the note replaces them.
            remind_schedule=DEFAULT_REPEAT,
            remind_at=first_reminder(DEFAULT_REPEAT, now, DEFAULT_REPEAT_TZ),
            timezone=DEFAULT_REPEAT_TZ,
            capture_text=text or None,
            created_at=now,
            updated_at=now,
        )
        self._todos.add(row)

        folder = self._dir(row.id)
        folder.mkdir(parents=True, exist_ok=True)
        stored: list[str] = []
        for image, ext in zip(images, exts, strict=True):
            attachment = TodoAttachmentRow(
                todo_id=row.id,
                filename=_safe_name(image.filename, ext),
                content_type=image.content_type,
                size=len(image.data),
                created_at=now,
            )
            attachment.id = uuid.uuid4()
            attachment.stored_name = f"{attachment.id}.{ext}"
            (folder / attachment.stored_name).write_bytes(image.data)
            self._todos.add_attachment(attachment)
            stored.append(attachment.stored_name)

        if use_claude:
            system, prompt = build_capture_prompt(text, stored, now=now, tz=tz)
            job = self._jobs.enqueue(
                kind=kinds.TODO_CAPTURE,
                title=f"Todo: {title}"[:200],
                prompt=prompt,
                payload={
                    "todo_id": str(row.id),
                    # The pasted note's own zone, for a reminder Claude finds in it.
                    "timezone": tz,
                    "system": system,
                    "model": self._jobs.light_model(),
                    "timeout_seconds": _CAPTURE_TIMEOUT_SECONDS,
                    # Read the pasted images and nothing else.
                    "cwd": str(folder),
                    "allowed_tools": ["Read"],
                },
            )
            row.capture_job_id = job.id
            self._session.flush()
        return self.get(row.id)

    def apply_capture(self, job: JobRow) -> None:
        """The capture job's completion handler. Ignores a todo that was deleted, edited by hand
        while the job ran (no longer a draft), or captured again since."""
        row = self._todos.get(uuid.UUID(job.payload["todo_id"]))
        if row is None or row.status != "draft" or row.capture_job_id != job.id:
            return
        now = datetime.now(UTC)
        row.status = "open"
        row.updated_at = now
        note_tz = job.payload.get("timezone") or row.timezone
        captured = (
            parse_capture(job.result or "", tz=note_tz) if job.status == "succeeded" else None
        )
        if captured is None:
            # Keep what was pasted; the user can tidy it up by hand.
            row.description = _rest_of(row.capture_text or "")
            row.capture_error = (
                job.error
                if job.status == "failed" and job.error
                else "Claude couldn't turn this into a todo; the pasted text is kept as is."
            )
            return
        row.title = captured.title
        row.description = captured.description
        row.priority = captured.priority
        row.due_at = captured.due_at
        if captured.remind_at and captured.remind_at > now:
            # The note asked for its own reminder: that replaces the built-in times.
            row.remind_at = captured.remind_at
            row.remind_schedule = captured.remind_schedule
            row.timezone = note_tz
        row.capture_error = None

    # --- reminders ----------------------------------------------------------------------
    def fire_due(self, now: datetime | None = None) -> int:
        """Queue a notification for every reminder that has passed (the ticker calls this), then
        move recurring reminders on and clear one-off ones."""
        now = now or datetime.now(UTC)
        fired = 0
        for row in self._todos.claim_due_reminders(now):
            self._todos.add_notification(
                TodoNotificationRow(id=uuid.uuid4(), todo_id=row.id, fired_at=now)
            )
            row.remind_at = after_firing(
                row.remind_schedule, row.remind_at or now, now, row.timezone
            )
            fired += 1
        return fired

    def undelivered_notifications(self) -> list[TodoNotificationResult]:
        return [
            TodoNotificationResult(
                id=n.id,
                todo_id=t.id,
                title=t.title,
                priority=t.priority,  # type: ignore[arg-type]
                fired_at=n.fired_at,
            )
            for n, t in self._todos.undelivered()
        ]

    def mark_delivered(self, notification_id: uuid.UUID) -> None:
        row = self._todos.get_notification(notification_id)
        if row is None:
            raise NotFoundError("Notification not found")
        if row.delivered_at is None:
            row.delivered_at = datetime.now(UTC)

    # --- internals ----------------------------------------------------------------------
    def _require(self, todo_id: uuid.UUID) -> TodoRow:
        row = self._todos.get(todo_id)
        if row is None:
            raise NotFoundError("Todo not found")
        return row

    def _dir(self, todo_id: uuid.UUID) -> Path:
        return self._root / str(todo_id)

    def _timezone(self, tz: str) -> str:
        try:
            validate_schedule("manual", tz or "UTC")  # validates the zone
        except ScheduleError as exc:
            raise ValidationError(str(exc)) from exc
        return tz or "UTC"

    def _apply(self, row: TodoRow, data: CreateTodo | UpdateTodo) -> None:
        tz = self._timezone(data.timezone)
        try:
            repeat = validate_repeat(data.remind_schedule, tz)
        except ScheduleError as exc:
            raise ValidationError(str(exc)) from exc
        if repeat == DEFAULT_REPEAT:
            tz = DEFAULT_REPEAT_TZ  # the built-in times are Berlin times, wherever you are
        row.title = data.title.strip()
        row.description = data.description.strip()
        row.priority = data.priority
        row.due_at = data.due_at
        row.remind_schedule = repeat
        row.timezone = tz
        # A repeat without a first time starts at its next slot.
        row.remind_at = data.remind_at or (
            first_reminder(repeat, datetime.now(UTC), tz) if repeat else None
        )

    def _set_status(self, row: TodoRow, status: str) -> None:
        if status == "done":
            if row.status != "done":
                row.completed_at = datetime.now(UTC)
            # A done todo never reminds again.
            row.remind_at = None
            self._todos.drop_pending_notifications(row.id)
            self._cancel_capture(row)
        else:
            row.completed_at = None
            # Reopened: a recurring reminder picks up again from its next slot.
            if row.status == "done" and row.remind_schedule and row.remind_at is None:
                row.remind_at = first_reminder(row.remind_schedule, datetime.now(UTC), row.timezone)
        row.status = status

    def _cancel_capture(self, row: TodoRow) -> None:
        """Withdraw a capture job that hasn't started, so it doesn't spend a session for nothing."""
        if row.capture_job_id is None:
            return
        job = self._jobs.summaries([row.capture_job_id]).get(row.capture_job_id)
        if job is not None and job.status == "pending":
            self._jobs.cancel(row.capture_job_id)

    def _results(self, rows: list[TodoRow]) -> list[TodoResult]:
        attachments = self._todos.attachments_for([r.id for r in rows])
        return [TodoResult.of(r, attachments.get(r.id, [])) for r in rows]


def _rest_of(text: str) -> str:
    """Everything after the first non-empty line (which became the title)."""
    lines = (text or "").strip().splitlines()
    return "\n".join(lines[1:]).strip() if lines else ""


def _safe_name(filename: str, ext: str) -> str:
    name = Path(filename or "").name.strip()
    return name[:255] if name else f"pasted.{ext}"

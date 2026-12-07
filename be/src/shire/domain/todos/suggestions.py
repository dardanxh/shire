"""Todo suggestions: Claude reads a report (an AI action's latest HTML) and proposes todos, which
the user accepts or rejects before any of them exists.

The job (`todo.suggest`) runs on the host runner for the same reason as todo capture — the
Docker engine's login is rejected by the org policy — in an empty scratch directory: everything
it needs is in the prompt.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy.orm import Session

from shire.core.exceptions import ConflictError, NotFoundError, ValidationError
from shire.core.schedule import ScheduleError, validate_schedule
from shire.domain.ai_actions.services import AiActionService
from shire.domain.jobs import kinds
from shire.domain.jobs.models import JobRow
from shire.domain.jobs.services import JobService
from shire.domain.todos.models import TodoSuggestionBatchRow
from shire.domain.todos.schemas import (
    AcceptTodoSuggestions,
    CreateTodo,
    CreateTodoSuggestions,
    TodoSuggestionBatchResult,
    TodoSuggestionResult,
)
from shire.domain.todos.services import TodoService
from shire.domain.todos.suggest import (
    build_suggest_prompt,
    parse_suggestions,
    report_text,
    todo_description,
)

# Reading a long report and writing a few dozen todos.
_SUGGEST_TIMEOUT_SECONDS = 600


class TodoSuggestionService:
    def __init__(self, session: Session) -> None:
        self._session = session
        self._jobs = JobService(session)

    def get(self, batch_id: uuid.UUID) -> TodoSuggestionBatchResult:
        return _result(self._require(batch_id))

    def create(self, data: CreateTodoSuggestions) -> TodoSuggestionBatchResult:
        actions = AiActionService(self._session)
        action = actions.get(data.ai_action_id)
        report = report_text(actions.report_html(data.ai_action_id))
        if not report:
            raise ValidationError("This report has no text to read.")

        now = datetime.now(UTC)
        tz = data.timezone or "UTC"
        try:
            validate_schedule("manual", tz)  # validates the zone
        except ScheduleError as exc:
            raise ValidationError(str(exc)) from exc
        when = action.last_report_at.strftime("%d %b %Y %H:%M UTC") if action.last_report_at else ""
        source = f"AI action “{action.title}”" + (f", report of {when}" if when else "")
        row = TodoSuggestionBatchRow(
            id=uuid.uuid4(),
            source_kind="ai_action",
            source_id=action.id,
            source_title=source[:300],
            status="pending",
            items=[],
            timezone=tz,
            created_at=now,
            updated_at=now,
        )
        self._session.add(row)
        system, prompt = build_suggest_prompt(report, source=source, now=now, tz=tz)
        job = self._jobs.enqueue(
            kind=kinds.TODO_SUGGEST,
            title=f"Todos from: {action.title}"[:200],
            prompt=prompt,
            payload={
                "batch_id": str(row.id),
                "system": system,
                "model": self._jobs.engine_defaults()[0],
                "timeout_seconds": _SUGGEST_TIMEOUT_SECONDS,
                # Everything is in the prompt: an empty directory, nothing to read.
                "scratch_workspace": True,
                "allowed_tools": ["Read"],
            },
        )
        row.job_id = job.id
        self._session.flush()
        return _result(row)

    def apply_result(self, job: JobRow) -> None:
        """The suggest job's completion handler: store the proposals, or why there are none."""
        row = self._session.get(TodoSuggestionBatchRow, uuid.UUID(job.payload["batch_id"]))
        if row is None or row.status != "pending" or row.job_id != job.id:
            return
        row.updated_at = datetime.now(UTC)
        suggestions = parse_suggestions(job.result or "") if job.status == "succeeded" else None
        if suggestions is None:
            row.status = "failed"
            row.error = (
                job.error
                if job.status != "succeeded" and job.error
                else "Claude couldn't read todos out of this report. Try again."
            )
            return
        row.items = [
            {
                "key": str(i),
                "title": s.title,
                "description": s.description,
                "priority": s.priority,
                "due_at": s.due_at.isoformat() if s.due_at else None,
                "links": s.links,
                "state": "pending",
                "todo_id": None,
            }
            for i, s in enumerate(suggestions)
        ]
        row.status = "ready"

    def accept(self, batch_id: uuid.UUID, data: AcceptTodoSuggestions) -> TodoSuggestionBatchResult:
        """Create a todo for every accepted suggestion and reject the rest. Each lands with its
        links and source in the description, and the built-in reminders."""
        row = self._require(batch_id)
        if row.status != "ready":
            raise ConflictError(
                "These suggestions were already handled."
                if row.status == "done"
                else "The suggestions aren't ready yet."
            )
        chosen = {a.key: a for a in data.accept}
        known = {item["key"] for item in row.items}
        if unknown := sorted(set(chosen) - known):
            raise ValidationError(f"Unknown suggestion: {', '.join(unknown)}")

        todos = TodoService(self._session)
        items = []
        for item in row.items:
            item = dict(item)
            pick = chosen.get(item["key"])
            if pick is None:
                item["state"] = "rejected"
            else:
                due = item.get("due_at")
                todo = todos.create(
                    CreateTodo(
                        title=pick.title or item["title"],
                        description=todo_description(item, source=row.source_title),
                        priority=pick.priority or item["priority"],
                        due_at=datetime.fromisoformat(due) if due else None,
                        timezone=row.timezone,
                    )
                )
                item["state"] = "accepted"
                item["todo_id"] = str(todo.id)
            items.append(item)
        row.items = items  # reassigned, so the JSON column is seen as changed
        row.status = "done"
        row.updated_at = datetime.now(UTC)
        self._session.flush()
        return _result(row)

    def _require(self, batch_id: uuid.UUID) -> TodoSuggestionBatchRow:
        row = self._session.get(TodoSuggestionBatchRow, batch_id)
        if row is None:
            raise NotFoundError("Suggestions not found")
        return row


def _result(row: TodoSuggestionBatchRow) -> TodoSuggestionBatchResult:
    return TodoSuggestionBatchResult(
        id=row.id,
        source_kind=row.source_kind,
        source_id=row.source_id,
        source_title=row.source_title,
        status=row.status,  # type: ignore[arg-type]
        error=row.error,
        items=[
            TodoSuggestionResult(
                key=item["key"],
                title=item["title"],
                description=item["description"],
                priority=item["priority"],
                due_at=datetime.fromisoformat(item["due_at"]) if item.get("due_at") else None,
                links=item.get("links") or [],
                state=item["state"],
                todo_id=uuid.UUID(item["todo_id"]) if item.get("todo_id") else None,
            )
            for item in row.items or []
        ],
        created_at=row.created_at,
    )

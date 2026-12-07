"""Todo jobs: the completion handler that writes a captured todo from the Claude job's answer."""

from __future__ import annotations

from shire.core.db import unit_of_work
from shire.domain.jobs.models import JobRow


def handle_todo_suggest(job: JobRow) -> None:
    from shire.domain.todos.suggestions import TodoSuggestionService

    with unit_of_work() as session:
        TodoSuggestionService(session).apply_result(job)


def handle_todo_capture(job: JobRow) -> None:
    from shire.domain.todos.services import TodoService

    with unit_of_work() as session:
        TodoService(session).apply_capture(job)

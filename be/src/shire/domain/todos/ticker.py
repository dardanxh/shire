"""The reminder ticker: a daemon thread (started from the FastAPI lifespan) that turns due
reminders into queued notifications for the browser to show.

Same shape as the AI Actions ticker: each tick is its own transaction and due rows are claimed
with `FOR UPDATE SKIP LOCKED`, so two backend instances can never fire a reminder twice.
"""

from __future__ import annotations

import logging
import threading

from shire.core.db import unit_of_work

logger = logging.getLogger(__name__)

_TICK_SECONDS = 30.0


def start(stop_event: threading.Event) -> threading.Thread:
    thread = threading.Thread(target=_run, args=(stop_event,), daemon=True, name="todos-ticker")
    thread.start()
    return thread


def _run(stop_event: threading.Event) -> None:
    from shire.domain.todos.services import TodoService

    while not stop_event.wait(_TICK_SECONDS):
        try:
            with unit_of_work() as session:
                fired = TodoService(session).fire_due()
            if fired:
                logger.info("Todos ticker fired %d reminder(s)", fired)
        except Exception:
            logger.exception("Todos ticker tick failed")

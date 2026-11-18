"""Schedules shared by AI Actions and todo reminders. Pure, so every rule is unit-testable.

`manual | every:<N>m | every:<N>h | hourly | daily | weekdays | weekly | cron:<expr>`, evaluated in
the owner's own timezone.
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from cronsim import CronSim, CronSimError

_PRESET_CRON = {
    "hourly": "0 * * * *",
    "daily": "0 9 * * *",
    "weekdays": "0 9 * * 1-5",
    "weekly": "0 9 * * 1",
}
_EVERY = re.compile(r"^every:(\d+)([mh])$")
# An AI action run is a full agent session and a reminder is an interruption; anything tighter
# is a mistake.
MIN_INTERVAL_MINUTES = 15


class ScheduleError(ValueError):
    pass


def _zone(tz: str) -> ZoneInfo:
    try:
        return ZoneInfo(tz or "UTC")
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise ScheduleError(f"Unknown timezone {tz!r}.") from exc


def validate_schedule(schedule: str, tz: str = "UTC") -> str:
    """Normalise and validate; raises ScheduleError with a user-facing message."""
    schedule = (schedule or "").strip()
    _zone(tz)
    if schedule == "manual" or schedule in _PRESET_CRON:
        return schedule
    if match := _EVERY.match(schedule):
        minutes = int(match.group(1)) * (60 if match.group(2) == "h" else 1)
        if minutes < MIN_INTERVAL_MINUTES:
            raise ScheduleError(f"Run at most every {MIN_INTERVAL_MINUTES} minutes.")
        return schedule
    if schedule.startswith("cron:"):
        expr = schedule[len("cron:") :].strip()
        try:
            fires = CronSim(expr, datetime.now(_zone(tz)))
            gap = _min_cron_gap(fires)
        except CronSimError as exc:
            raise ScheduleError(f"Invalid cron expression: {expr!r}") from exc
        if gap is not None and gap < timedelta(minutes=MIN_INTERVAL_MINUTES):
            raise ScheduleError(f"Run at most every {MIN_INTERVAL_MINUTES} minutes.")
        return f"cron:{expr}"
    raise ScheduleError(
        f"Unknown schedule {schedule!r}. Use manual, every:<N>m, every:<N>h, hourly, daily, "
        "weekdays, weekly, or cron:<expr>."
    )


# Enough consecutive fires to see a week of a dense expression (e.g. `*/5 9-17 * * 1-5`).
_CRON_GAP_SAMPLE = 200


def _min_cron_gap(fires: CronSim) -> timedelta | None:
    """The tightest spacing between consecutive fires, or None if it fires at most once."""
    previous: datetime | None = None
    gap: timedelta | None = None
    for _ in range(_CRON_GAP_SAMPLE):
        try:
            current = next(fires)
        except StopIteration:
            break
        if previous is not None:
            gap = current - previous if gap is None else min(gap, current - previous)
        previous = current
    return gap


def next_run_after(schedule: str, after: datetime, tz: str = "UTC") -> datetime | None:
    """The first scheduled time strictly after `after` (aware), or None for manual."""
    schedule = validate_schedule(schedule, tz)
    if schedule == "manual":
        return None
    if match := _EVERY.match(schedule):
        minutes = int(match.group(1)) * (60 if match.group(2) == "h" else 1)
        return after + timedelta(minutes=minutes)
    expr = _PRESET_CRON.get(schedule) or schedule[len("cron:") :]
    local = after.astimezone(_zone(tz))
    return next(CronSim(expr, local)).astimezone(after.tzinfo)

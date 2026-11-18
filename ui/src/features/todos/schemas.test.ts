import { describe, expect, it } from "vitest";

import {
  DEFAULT_REPEAT,
  fromLocalInput,
  joinRepeat,
  REPEAT_CUSTOM,
  REPEAT_ONCE,
  splitRepeat,
  toLocalInput,
} from "./schemas";

describe("todo form helpers", () => {
  it("round-trips a time through the datetime-local input", () => {
    const iso = new Date(2026, 10, 19, 9, 30).toISOString();
    expect(toLocalInput(iso)).toBe("2026-11-19T09:30");
    expect(fromLocalInput(toLocalInput(iso))).toBe(iso);
    expect(toLocalInput(null)).toBe("");
    expect(fromLocalInput("")).toBeNull();
  });

  it("keeps the built-in reminders as a preset", () => {
    expect(splitRepeat(DEFAULT_REPEAT)).toEqual({
      repeatPreset: DEFAULT_REPEAT,
      customRepeat: "",
    });
  });

  it("maps repeats between the API and the form", () => {
    expect(splitRepeat(null)).toEqual({
      repeatPreset: REPEAT_ONCE,
      customRepeat: "",
    });
    expect(splitRepeat("daily")).toEqual({
      repeatPreset: "daily",
      customRepeat: "",
    });
    expect(splitRepeat("cron:0 9 * * 1")).toEqual({
      repeatPreset: REPEAT_CUSTOM,
      customRepeat: "cron:0 9 * * 1",
    });
    expect(
      joinRepeat({ repeatPreset: REPEAT_ONCE, customRepeat: "x" }),
    ).toBeNull();
    expect(joinRepeat({ repeatPreset: "weekdays", customRepeat: "" })).toBe(
      "weekdays",
    );
    expect(
      joinRepeat({ repeatPreset: REPEAT_CUSTOM, customRepeat: " every:2h " }),
    ).toBe("every:2h");
  });
});

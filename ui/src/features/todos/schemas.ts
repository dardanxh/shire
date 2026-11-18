import type { TFunction } from "i18next";
import { z } from "zod";
import { describeSchedule } from "@/features/ai-actions/schedule";
import { SCHEDULE_PRESETS } from "@/features/ai-actions/schemas";

/** The built-in reminders every todo gets: 09:00, 12:00 and 15:00 Berlin time, daily. Mirrors
 *  `todos.domain.DEFAULT_REPEAT`; the API pins it to Europe/Berlin whatever the browser's zone. */
export const DEFAULT_REPEAT = "cron:0 9,12,15 * * *";

/** Reminder repeats: the default, then AI Actions' presets minus `manual` (one-off is ""). */
export const REPEAT_ONCE = "";
export const REPEAT_CUSTOM = "custom";
export const REPEAT_PRESETS = [
  DEFAULT_REPEAT,
  ...SCHEDULE_PRESETS.filter((p) => p !== "manual"),
];

/** A repeat in words, naming the built-in default rather than spelling out its cron. */
export function describeRepeat(schedule: string, t: TFunction): string {
  return schedule === DEFAULT_REPEAT
    ? t("todos.form.repeat.default")
    : describeSchedule(schedule, t);
}

/**
 * Edit form. Dates are `datetime-local` strings in the browser's zone ("" = none); the page
 * converts them to ISO for the API. The repeat is a preset, or `custom` + free text the server
 * validates (`cron:<expr>`, `every:<N>h`). A repeat with no "remind at" starts at its next slot
 * (the server works it out), so only "doesn't repeat" + an empty time means no reminder.
 */
export function makeTodoSchema(t: TFunction) {
  return z
    .object({
      title: z.string().trim().min(1, t("todos.form.title.required")),
      description: z.string(),
      priority: z.enum(["urgent", "high", "medium", "low"]),
      status: z.enum(["open", "in_progress", "done"]),
      dueAt: z.string(),
      remindAt: z.string(),
      repeatPreset: z.string(),
      customRepeat: z.string(),
    })
    .refine(
      (v) => v.repeatPreset !== REPEAT_CUSTOM || !!v.customRepeat.trim(),
      {
        path: ["customRepeat"],
        message: t("todos.form.custom_repeat.required"),
      },
    );
}

export type TodoFormValues = z.infer<ReturnType<typeof makeTodoSchema>>;

/** ISO → the `datetime-local` value for the same instant in the browser's zone. */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A `datetime-local` value (browser zone) → ISO, or null when empty. */
export function fromLocalInput(value: string): string | null {
  return value ? new Date(value).toISOString() : null;
}

export function splitRepeat(schedule: string | null | undefined): {
  repeatPreset: string;
  customRepeat: string;
} {
  if (!schedule) return { repeatPreset: REPEAT_ONCE, customRepeat: "" };
  return (REPEAT_PRESETS as readonly string[]).includes(schedule)
    ? { repeatPreset: schedule, customRepeat: "" }
    : { repeatPreset: REPEAT_CUSTOM, customRepeat: schedule };
}

export function joinRepeat(
  values: Pick<TodoFormValues, "repeatPreset" | "customRepeat">,
): string | null {
  if (values.repeatPreset === REPEAT_ONCE) return null;
  return values.repeatPreset === REPEAT_CUSTOM
    ? values.customRepeat.trim() || null
    : values.repeatPreset;
}

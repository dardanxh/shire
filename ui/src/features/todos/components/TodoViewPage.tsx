import { standardSchemaResolver } from "@hookform/resolvers/standard-schema";
import { useNavigate } from "@tanstack/react-router";
import {
  AlarmClockIcon,
  AlertTriangleIcon,
  CheckIcon,
  ChevronDownIcon,
  Loader2Icon,
  RotateCcwIcon,
  Trash2Icon,
} from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import {
  FormFooter,
  SelectField,
  TextareaField,
  TextField,
} from "@/components/shared/form-fields";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Form } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/skeleton";
import { extractErrorMessage } from "@/lib/api";
import {
  attachmentUrl,
  browserTimezone,
  PRIORITIES,
  type Todo,
  type TodoUpdateIn,
  useSetTodoDoneMutation,
  useSnoozeTodoMutation,
  useTodoQuery,
  useUpdateTodoMutation,
} from "../api";
import {
  describeRepeat,
  fromLocalInput,
  joinRepeat,
  makeTodoSchema,
  REPEAT_CUSTOM,
  REPEAT_ONCE,
  REPEAT_PRESETS,
  splitRepeat,
  type TodoFormValues,
  toLocalInput,
} from "../schemas";
import { DeleteTodoDialog } from "./DeleteTodoDialog";
import { PriorityBadge } from "./PriorityBadge";

function toFormValues(todo: Todo): TodoFormValues {
  return {
    title: todo.title,
    description: todo.description,
    priority: todo.priority,
    // A draft is edited as open: saving it takes it out of Claude's hands.
    status: todo.status === "draft" ? "open" : todo.status,
    dueAt: toLocalInput(todo.due_at),
    remindAt: toLocalInput(todo.remind_at),
    ...splitRepeat(todo.remind_schedule),
  };
}

function toBody(values: TodoFormValues): TodoUpdateIn {
  return {
    title: values.title.trim(),
    description: values.description,
    priority: values.priority,
    status: values.status,
    due_at: fromLocalInput(values.dueAt),
    remind_at: fromLocalInput(values.remindAt),
    remind_schedule: joinRepeat(values),
    timezone: browserTimezone(),
  };
}

/** Minutes from now until tomorrow 09:00 in the browser's zone. */
function minutesUntilTomorrowNine(): number {
  const at = new Date();
  at.setDate(at.getDate() + 1);
  at.setHours(9, 0, 0, 0);
  return Math.max(1, Math.round((at.getTime() - Date.now()) / 60_000));
}

/** One todo: edit every field, snooze or tick it off, see what was pasted. */
export function TodoViewPage({ id }: { id: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: todo, isPending, isError, error } = useTodoQuery(id);
  const [deleting, setDeleting] = useState(false);

  if (isPending) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-10 w-1/3" />
        <Skeleton className="h-96 rounded-xl" />
      </div>
    );
  }
  if (isError || !todo) {
    return (
      <p className="text-sm text-destructive">
        {t("todos.load_error", { message: extractErrorMessage(error) })}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold">{todo.title}</h1>
          <PriorityBadge priority={todo.priority} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DoneButton todo={todo} />
          <SnoozeMenu todo={todo} />
          <Button
            variant="ghost"
            className="text-destructive"
            onClick={() => setDeleting(true)}
          >
            <Trash2Icon />
            {t("common.actions.delete")}
          </Button>
        </div>
      </div>

      {todo.status === "draft" ? (
        <Card className="flex-row items-center gap-3 p-3 text-sm">
          <Loader2Icon className="size-4 animate-spin text-muted-foreground" />
          {t("todos.draft")}
        </Card>
      ) : null}
      {todo.capture_error ? (
        <Card className="flex-row items-start gap-3 border-warning/30 bg-warning/5 p-3 text-sm">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning" />
          <div className="min-w-0 space-y-1">
            <p className="font-medium">{t("todos.capture_failed")}</p>
            <p className="break-words whitespace-pre-wrap text-muted-foreground">
              {todo.capture_error}
            </p>
          </div>
        </Card>
      ) : null}

      <TodoForm todo={todo} />

      {todo.attachments.length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-sm font-medium">{t("todos.view.attachments")}</h2>
          <ul className="flex flex-wrap gap-3">
            {todo.attachments.map((a) => (
              <li key={a.id}>
                <a
                  href={attachmentUrl(todo.id, a.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <img
                    src={attachmentUrl(todo.id, a.id)}
                    alt={a.filename}
                    className="h-40 max-w-xs rounded-lg border object-contain"
                  />
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {todo.capture_text ? (
        <details className="rounded-lg border bg-card p-3 text-sm">
          <summary className="cursor-pointer font-medium">
            {t("todos.view.pasted")}
          </summary>
          <pre className="mt-3 break-words whitespace-pre-wrap rounded-md bg-muted/60 p-3 font-sans text-xs">
            {todo.capture_text}
          </pre>
        </details>
      ) : null}

      <DeleteTodoDialog
        todo={todo}
        open={deleting}
        onOpenChange={setDeleting}
        onDeleted={() => navigate({ to: "/todos", search: {} })}
      />
    </div>
  );
}

function TodoForm({ todo }: { todo: Todo }) {
  const { t } = useTranslation();
  const { mutate: updateTodo, isPending } = useUpdateTodoMutation(todo.id);
  const form = useForm<TodoFormValues>({
    resolver: standardSchemaResolver(makeTodoSchema(t)),
    values: toFormValues(todo),
  });
  const repeatPreset = form.watch("repeatPreset");
  const disabled = isPending || todo.status === "draft";

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit((values) =>
          updateTodo(toBody(values), {
            onSuccess: (saved) =>
              toast.success(t("todos.toast.saved", { title: saved.title })),
          }),
        )}
        className="space-y-5 rounded-xl border bg-card p-4"
      >
        <TextField<TodoFormValues>
          name="title"
          label={t("todos.form.title.label")}
          required
          disabled={disabled}
        />
        <TextareaField<TodoFormValues>
          name="description"
          label={t("todos.form.description.label")}
          description={t("todos.form.description.hint")}
          rows={6}
          disabled={disabled}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField<TodoFormValues>
            name="priority"
            label={t("todos.form.priority.label")}
            disabled={disabled}
            options={PRIORITIES.map((p) => ({
              value: p,
              label: t(`todos.priority.${p}`),
            }))}
          />
          <SelectField<TodoFormValues>
            name="status"
            label={t("todos.form.status.label")}
            disabled={disabled}
            options={(["open", "in_progress", "done"] as const).map((s) => ({
              value: s,
              label: t(`todos.status.${s}`),
            }))}
          />
          <TextField<TodoFormValues>
            name="dueAt"
            type="datetime-local"
            label={t("todos.form.due_at.label")}
            disabled={disabled}
          />
          <TextField<TodoFormValues>
            name="remindAt"
            type="datetime-local"
            label={t("todos.form.remind_at.label")}
            description={t("todos.form.remind_at.description")}
            disabled={disabled}
          />
          <SelectField<TodoFormValues>
            name="repeatPreset"
            label={t("todos.form.repeat.label")}
            disabled={disabled}
            options={[
              { value: REPEAT_ONCE, label: t("todos.form.repeat.once") },
              ...REPEAT_PRESETS.map((p) => ({
                value: p,
                label: describeRepeat(p, t),
              })),
              { value: REPEAT_CUSTOM, label: t("todos.form.repeat.custom") },
            ]}
          />
          {repeatPreset === REPEAT_CUSTOM ? (
            <TextField<TodoFormValues>
              name="customRepeat"
              label={t("todos.form.custom_repeat.label")}
              description={t("todos.form.custom_repeat.description")}
              placeholder="cron:0 9 * * 1"
              disabled={disabled}
            />
          ) : null}
        </div>
        <FormFooter submitLabel={t("todos.form.save")} isPending={disabled} />
      </form>
    </Form>
  );
}

function DoneButton({ todo }: { todo: Todo }) {
  const { t } = useTranslation();
  const { mutate: setDone, isPending } = useSetTodoDoneMutation();
  const done = todo.status === "done";
  return (
    <Button
      variant={done ? "outline" : "default"}
      disabled={isPending || todo.status === "draft"}
      onClick={() =>
        setDone(
          { id: todo.id, done: !done },
          {
            onSuccess: (saved) =>
              toast.success(
                t(done ? "todos.toast.reopened" : "todos.toast.done", {
                  title: saved.title,
                }),
              ),
          },
        )
      }
    >
      {done ? <RotateCcwIcon /> : <CheckIcon />}
      {done ? t("todos.view.reopen") : t("todos.view.done")}
    </Button>
  );
}

function SnoozeMenu({ todo }: { todo: Todo }) {
  const { t } = useTranslation();
  const { mutate: snooze, isPending } = useSnoozeTodoMutation();
  if (todo.status === "done" || todo.status === "draft") return null;
  const pick = (minutes: number) =>
    snooze(
      { id: todo.id, minutes },
      {
        onSuccess: (saved) =>
          toast.success(t("todos.toast.snoozed", { title: saved.title })),
      },
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="outline" disabled={isPending}>
            <AlarmClockIcon />
            {t("todos.view.snooze")}
            <ChevronDownIcon />
          </Button>
        }
      />
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => pick(15)}>
          {t("todos.view.snooze_15m")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => pick(60)}>
          {t("todos.view.snooze_1h")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => pick(minutesUntilTomorrowNine())}>
          {t("todos.view.snooze_tomorrow")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

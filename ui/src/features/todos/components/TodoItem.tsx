import { Link } from "@tanstack/react-router";
import {
  AlertTriangleIcon,
  BellIcon,
  ImageIcon,
  Loader2Icon,
  RepeatIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Checkbox } from "@/components/ui/checkbox";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { type Todo, useSetTodoDoneMutation } from "../api";
import { describeRepeat } from "../schemas";
import { PriorityBadge } from "./PriorityBadge";

/** One todo in the list: tick it done, or open it to edit. */
export function TodoItem({ todo, overdue }: { todo: Todo; overdue?: boolean }) {
  const { t } = useTranslation();
  const { mutate: setDone, isPending } = useSetTodoDoneMutation();
  const done = todo.status === "done";
  const draft = todo.status === "draft";

  return (
    <li className="relative flex items-start gap-3 rounded-lg border bg-card px-3 py-2.5 transition-colors hover:border-primary/40">
      {/* Above the row-wide link overlay, so ticking it never opens the todo. */}
      <Checkbox
        checked={done}
        disabled={draft || isPending}
        onCheckedChange={(checked) =>
          setDone(
            { id: todo.id, done: checked },
            {
              onSuccess: (saved) =>
                toast.success(
                  t(checked ? "todos.toast.done" : "todos.toast.reopened", {
                    title: saved.title,
                  }),
                ),
            },
          )
        }
        aria-label={t(done ? "todos.row.reopen" : "todos.row.mark_done", {
          title: todo.title,
        })}
        className="relative z-10 mt-0.5"
      />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/todos/$id"
            params={{ id: todo.id }}
            className={cn(
              "font-medium leading-snug after:absolute after:inset-0 after:content-['']",
              done && "text-muted-foreground line-through",
            )}
          >
            {todo.title}
          </Link>
          {draft ? null : <PriorityBadge priority={todo.priority} />}
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {draft ? (
            <span className="flex items-center gap-1">
              <Loader2Icon className="size-3.5 animate-spin" />
              {t("todos.draft")}
            </span>
          ) : null}
          {todo.capture_error ? (
            <span className="flex items-center gap-1 text-warning">
              <AlertTriangleIcon className="size-3.5" />
              {t("todos.capture_failed")}
            </span>
          ) : null}
          {todo.due_at ? (
            <span
              className={cn(overdue && !done && "font-medium text-destructive")}
            >
              {t("todos.row.due", { at: formatDateTime(todo.due_at) })}
            </span>
          ) : null}
          {todo.remind_at ? (
            <span className="flex items-center gap-1">
              <BellIcon className="size-3.5" />
              {t("todos.row.remind", { at: formatDateTime(todo.remind_at) })}
            </span>
          ) : null}
          {todo.remind_schedule ? (
            <span className="flex items-center gap-1">
              <RepeatIcon className="size-3.5" />
              {t("todos.row.repeat", {
                schedule: describeRepeat(todo.remind_schedule, t).toLowerCase(),
              })}
            </span>
          ) : null}
          {todo.attachments.length ? (
            <span className="flex items-center gap-1">
              <ImageIcon className="size-3.5" />
              {t("todos.row.attachments", { count: todo.attachments.length })}
            </span>
          ) : null}
        </p>
      </div>
    </li>
  );
}

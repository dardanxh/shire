import { useNavigate, useSearch } from "@tanstack/react-router";
import { ChevronRightIcon, ListTodoIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Card } from "@/components/ui/card";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Skeleton } from "@/components/ui/skeleton";
import { extractErrorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  PRIORITIES,
  type Todo,
  type TodoPriority,
  useTodosQuery,
} from "../api";
import { CaptureBox } from "./CaptureBox";
import { TodoItem } from "./TodoItem";

type Group = "overdue" | "today" | "upcoming" | "no_date";
const GROUPS: Group[] = ["overdue", "today", "upcoming", "no_date"];

/** Which date bucket an open todo falls in, by its due date in the browser's zone. */
function groupOf(todo: Todo, now: Date): Group {
  if (!todo.due_at) return "no_date";
  const due = new Date(todo.due_at);
  if (due < now) return "overdue";
  return due.toDateString() === now.toDateString() ? "today" : "upcoming";
}

/** The capture box, then open todos grouped by due date, then the done ones (collapsed). */
export function TodosPage() {
  const { t } = useTranslation();
  const navigate = useNavigate({ from: "/todos/" });
  const { priority } = useSearch({ from: "/todos/" });
  const { data: todos, isPending, isError, error } = useTodosQuery();

  const now = new Date();
  const shown = (todos ?? []).filter(
    (td) => !priority || td.priority === priority,
  );
  const open = shown.filter((td) => td.status !== "done");
  const done = shown.filter((td) => td.status === "done");
  const grouped = new Map<Group, Todo[]>(GROUPS.map((g) => [g, []]));
  for (const todo of open) grouped.get(groupOf(todo, now))?.push(todo);

  const setPriority = (next: TodoPriority | undefined) =>
    navigate({ search: { priority: next } });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold">{t("todos.title")}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          {t("todos.desc")}
        </p>
      </div>

      <CaptureBox />

      <div className="flex flex-wrap gap-2">
        {[undefined, ...PRIORITIES].map((p) => (
          <button
            key={p ?? "all"}
            type="button"
            onClick={() => setPriority(p)}
            className={cn(
              "rounded-full border px-3 py-1 text-xs transition-colors",
              priority === p
                ? "border-primary bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {p ? t(`todos.priority.${p}`) : t("todos.filter.all")}
          </button>
        ))}
      </div>

      {isPending ? (
        <div className="space-y-2">
          {["a", "b", "c"].map((k) => (
            <Skeleton key={k} className="h-14 rounded-lg" />
          ))}
        </div>
      ) : null}

      {isError ? (
        <p className="text-sm text-destructive">
          {t("todos.load_error", { message: extractErrorMessage(error) })}
        </p>
      ) : null}

      {todos && open.length === 0 ? (
        <Card className="items-center gap-2 p-10 text-center">
          <ListTodoIcon className="size-8 text-muted-foreground" />
          <p className="font-medium">{t("todos.empty.title")}</p>
          <p className="max-w-md text-sm text-muted-foreground">
            {t("todos.empty.body")}
          </p>
        </Card>
      ) : null}

      {GROUPS.map((group) => {
        const items = grouped.get(group) ?? [];
        if (items.length === 0) return null;
        return (
          <section key={group} className="space-y-2">
            <h2
              className={cn(
                "text-xs font-medium tracking-wide text-muted-foreground uppercase",
                group === "overdue" && "text-destructive",
              )}
            >
              {t(`todos.groups.${group}`)}
            </h2>
            <ul className="space-y-2">
              {items.map((todo) => (
                <TodoItem
                  key={todo.id}
                  todo={todo}
                  overdue={group === "overdue"}
                />
              ))}
            </ul>
          </section>
        );
      })}

      {done.length > 0 ? (
        <Collapsible className="space-y-2">
          <CollapsibleTrigger className="group flex items-center gap-1 text-xs font-medium tracking-wide text-muted-foreground uppercase hover:text-foreground">
            <ChevronRightIcon className="size-4 transition-transform group-data-panel-open:rotate-90" />
            {t("todos.groups.done", { count: done.length })}
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <ul className="space-y-2">
              {done.map((todo) => (
                <TodoItem key={todo.id} todo={todo} />
              ))}
            </ul>
          </CollapsiblePanel>
        </Collapsible>
      ) : null}
    </div>
  );
}

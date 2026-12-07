import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertTriangleIcon,
  ExternalLinkIcon,
  ListTodoIcon,
  Loader2Icon,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Markdown } from "@/components/shared/Markdown";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { extractErrorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  type TodoSuggestion,
  useAcceptTodoSuggestionsMutation,
  useCreateTodoSuggestionsMutation,
  useTodoSuggestionsQuery,
} from "../api";
import { PriorityBadge } from "./PriorityBadge";

/**
 * "Create todos" for an AI action's report: Claude reads the whole report and proposes todos
 * (with every link), which you review here — untick what you don't want, fix a title — before
 * any of them is created.
 */
export function SuggestTodosButton({
  actionId,
  disabled,
}: {
  actionId: string;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [batchId, setBatchId] = useState<string | null>(null);
  const { mutate: createSuggestions, isPending: isStarting } =
    useCreateTodoSuggestionsMutation();

  const start = () => {
    setBatchId(null);
    setOpen(true);
    createSuggestions(actionId, {
      onSuccess: (batch) => setBatchId(batch.id),
      onError: () => setOpen(false),
    });
  };

  return (
    <>
      <Button
        variant="outline"
        disabled={disabled || isStarting}
        onClick={start}
      >
        {isStarting ? (
          <Loader2Icon className="animate-spin" />
        ) : (
          <ListTodoIcon />
        )}
        {t("todos.suggest.button")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t("todos.suggest.title")}</DialogTitle>
            <DialogDescription>
              {t("todos.suggest.description")}
            </DialogDescription>
          </DialogHeader>
          {batchId ? (
            <Review
              // A fresh run (Try again) starts a fresh review.
              key={batchId}
              batchId={batchId}
              onRetry={start}
              onDone={() => setOpen(false)}
            />
          ) : (
            <Reading />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Reading() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-center gap-2 py-10 text-center text-sm">
      <Loader2Icon className="size-6 animate-spin text-muted-foreground" />
      <p className="font-medium">{t("todos.suggest.reading")}</p>
      <p className="text-muted-foreground">{t("todos.suggest.reading_hint")}</p>
    </div>
  );
}

function Review({
  batchId,
  onRetry,
  onDone,
}: {
  batchId: string;
  onRetry: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: batch, isError, error } = useTodoSuggestionsQuery(batchId);
  const { mutate: accept, isPending: isAccepting } =
    useAcceptTodoSuggestionsMutation(batchId);
  // Everything starts selected; these hold what you changed.
  const [rejected, setRejected] = useState<ReadonlySet<string>>(new Set());
  const [titles, setTitles] = useState<Record<string, string>>({});

  if (isError) {
    return (
      <p className="text-sm text-destructive">{extractErrorMessage(error)}</p>
    );
  }
  if (!batch || batch.status === "pending") return <Reading />;
  if (batch.status === "failed") {
    return (
      <div className="space-y-3">
        <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div className="min-w-0 space-y-1">
            <p className="font-medium text-destructive">
              {t("todos.suggest.failed")}
            </p>
            <p className="break-words whitespace-pre-wrap text-muted-foreground">
              {batch.error}
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button onClick={onRetry}>{t("todos.suggest.retry")}</Button>
        </DialogFooter>
      </div>
    );
  }
  if (batch.items.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        {t("todos.suggest.none")}
      </p>
    );
  }

  const keep = batch.items.filter((item) => !rejected.has(item.key));
  const toggle = (key: string, on: boolean) =>
    setRejected((prev) => {
      const next = new Set(prev);
      if (on) next.delete(key);
      else next.add(key);
      return next;
    });
  const submit = (chosen: TodoSuggestion[]) =>
    accept(
      chosen.map((item) => ({
        key: item.key,
        title: titles[item.key]?.trim() || null,
      })),
      {
        onSuccess: () => {
          if (chosen.length) {
            toast.success(t("todos.suggest.added", { count: chosen.length }), {
              action: {
                label: t("todos.suggest.open_todos"),
                onClick: () => navigate({ to: "/todos", search: {} }),
              },
            });
          } else {
            toast.success(t("todos.suggest.rejected"));
          }
          onDone();
        },
      },
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span>
          {t("todos.suggest.selected", {
            selected: keep.length,
            count: batch.items.length,
          })}
        </span>
        <button
          type="button"
          className="hover:text-foreground"
          onClick={() => setRejected(new Set())}
        >
          {t("todos.suggest.select_all")}
        </button>
        <button
          type="button"
          className="hover:text-foreground"
          onClick={() => setRejected(new Set(batch.items.map((i) => i.key)))}
        >
          {t("todos.suggest.select_none")}
        </button>
      </div>

      <ul className="space-y-3">
        {batch.items.map((item, index) => {
          const on = !rejected.has(item.key);
          return (
            <li
              key={item.key}
              className={cn(
                "flex items-start gap-3 rounded-lg border p-3 transition-opacity",
                !on && "opacity-50",
              )}
            >
              <Checkbox
                checked={on}
                onCheckedChange={(checked) => toggle(item.key, checked)}
                aria-label={t("todos.suggest.toggle", { title: item.title })}
                className="mt-2"
              />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    value={titles[item.key] ?? item.title}
                    onChange={(event) =>
                      setTitles((prev) => ({
                        ...prev,
                        [item.key]: event.target.value,
                      }))
                    }
                    disabled={!on}
                    aria-label={t("todos.suggest.title_label", {
                      n: index + 1,
                    })}
                    className="h-8 min-w-0 flex-1 font-medium"
                  />
                  <PriorityBadge priority={item.priority} />
                  {item.due_at ? (
                    <span className="text-xs text-muted-foreground">
                      {t("todos.suggest.due", {
                        at: formatDateTime(item.due_at),
                      })}
                    </span>
                  ) : null}
                </div>
                {item.description ? (
                  <Markdown className="text-muted-foreground">
                    {item.description}
                  </Markdown>
                ) : null}
                {item.links.length ? (
                  <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    {item.links.map((link) => (
                      <li key={link.url}>
                        <a
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                        >
                          <ExternalLinkIcon className="size-3" />
                          {link.label}
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      <DialogFooter className="gap-2">
        <Link
          to="/todos"
          search={{}}
          className={cn(buttonVariants({ variant: "link" }), "mr-auto px-0")}
        >
          {t("todos.suggest.open_todos")}
        </Link>
        <Button
          variant="outline"
          disabled={isAccepting}
          onClick={() => submit([])}
        >
          {t("todos.suggest.reject_all")}
        </Button>
        <Button
          disabled={isAccepting || keep.length === 0}
          onClick={() => submit(keep)}
        >
          {isAccepting ? <Loader2Icon className="animate-spin" /> : null}
          {t("todos.suggest.accept", { count: keep.length })}
        </Button>
      </DialogFooter>
    </div>
  );
}

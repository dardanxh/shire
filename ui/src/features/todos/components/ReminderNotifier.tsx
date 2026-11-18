import { useNavigate } from "@tanstack/react-router";
import { BellRingIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  useMarkNotificationDeliveredMutation,
  useTodoNotificationsQuery,
} from "../api";

const DISMISSED_KEY = "shire.todos.notify-prompt-dismissed";

function permission(): NotificationPermission | "unsupported" {
  return typeof Notification === "undefined"
    ? "unsupported"
    : Notification.permission;
}

/**
 * Mounted once in the app shell: polls fired todo reminders and shows each as a desktop
 * notification (or an in-app toast when notifications are blocked), then marks it delivered.
 * Only works while a Shire tab is open; reminders that fired meanwhile show on the next visit.
 */
export function ReminderNotifier() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: pending } = useTodoNotificationsQuery();
  const { mutate: markDelivered } = useMarkNotificationDeliveredMutation();
  // Shown in this tab already, so a refetch before the delivered mark lands can't repeat one.
  const shown = useRef(new Set<string>());
  const [perm, setPerm] = useState(permission);
  const [dismissed, setDismissed] = useState(
    () => localStorage.getItem(DISMISSED_KEY) === "1",
  );

  // Side effect: hands fired reminders to the browser's Notification API (or a toast).
  useEffect(() => {
    for (const note of pending ?? []) {
      if (shown.current.has(note.id)) continue;
      shown.current.add(note.id);
      const open = () =>
        navigate({ to: "/todos/$id", params: { id: note.todo_id } });
      if (perm === "granted") {
        const n = new Notification(note.title, {
          body: t(`todos.priority.${note.priority}`),
          // One notification per todo on screen, across tabs and repeats.
          tag: note.todo_id,
        });
        n.onclick = () => {
          window.focus();
          open();
          n.close();
        };
      } else {
        toast(t("todos.notify.toast", { title: note.title }), {
          duration: Number.POSITIVE_INFINITY,
          action: { label: t("todos.notify.open"), onClick: open },
        });
      }
      markDelivered(note.id);
    }
  }, [pending, perm, navigate, markDelivered, t]);

  if (perm !== "default" || dismissed) return null;
  const dismiss = () => {
    localStorage.setItem(DISMISSED_KEY, "1");
    setDismissed(true);
  };
  return (
    <Card className="fixed right-4 bottom-4 z-50 w-80 gap-2 p-4 shadow-lg">
      <div className="flex items-start gap-2">
        <BellRingIcon className="mt-0.5 size-4 shrink-0 text-primary" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-sm font-medium">
            {t("todos.notify.enable_title")}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("todos.notify.enable_body")}
          </p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label={t("todos.notify.dismiss")}
          className="text-muted-foreground hover:text-foreground"
        >
          <XIcon className="size-4" />
        </button>
      </div>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={dismiss}>
          {t("todos.notify.dismiss")}
        </Button>
        <Button
          size="sm"
          onClick={() =>
            Notification.requestPermission().then((next) => {
              setPerm(next);
              if (next === "denied") toast(t("todos.notify.blocked"));
            })
          }
        >
          {t("todos.notify.enable")}
        </Button>
      </div>
    </Card>
  );
}

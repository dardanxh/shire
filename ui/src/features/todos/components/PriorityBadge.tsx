import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import type { TodoPriority } from "../api";

const VARIANT = {
  urgent: "destructive",
  high: "warning",
  medium: "secondary",
  low: "outline",
} as const;

/** The todo's priority; colour plus the word, so it never relies on colour alone. */
export function PriorityBadge({ priority }: { priority: TodoPriority }) {
  const { t } = useTranslation();
  return (
    <Badge variant={VARIANT[priority]}>{t(`todos.priority.${priority}`)}</Badge>
  );
}

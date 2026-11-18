import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { TodosPage } from "@/features/todos";

const searchSchema = z.object({
  priority: z
    .enum(["urgent", "high", "medium", "low"])
    .optional()
    .catch(undefined),
});

export const Route = createFileRoute("/todos/")({
  validateSearch: searchSchema,
  component: TodosPage,
});

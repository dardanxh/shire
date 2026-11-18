import { createFileRoute, Outlet } from "@tanstack/react-router";

/** Layout for /todos: the list at `/todos`, one todo at `/todos/$id`. */
export const Route = createFileRoute("/todos")({
  staticData: { crumb: "todos.crumb" },
  component: Outlet,
});

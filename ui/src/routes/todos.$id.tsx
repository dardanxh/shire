import { createFileRoute } from "@tanstack/react-router";

import { TodoViewPage } from "@/features/todos";

export const Route = createFileRoute("/todos/$id")({
  staticData: { crumb: "todos.view_crumb" },
  component: RouteComponent,
});

function RouteComponent() {
  const { id } = Route.useParams();
  return <TodoViewPage id={id} />;
}

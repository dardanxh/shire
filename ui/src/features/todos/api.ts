import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api";
import type { components } from "@/lib/api-types.gen";
import { env } from "@/lib/env";
import i18n from "@/lib/i18n";
import { todoKeys } from "./keys";

export type Todo = components["schemas"]["TodoResult"];
export type TodoIn = components["schemas"]["CreateTodo"];
export type TodoUpdateIn = components["schemas"]["UpdateTodo"];
export type TodoPriority = Todo["priority"];
export type TodoStatus = Todo["status"];
export type TodoNotification = components["schemas"]["TodoNotificationResult"];
export type TodoSuggestionBatch =
  components["schemas"]["TodoSuggestionBatchResult"];
export type TodoSuggestion = components["schemas"]["TodoSuggestionResult"];
export type AcceptedSuggestionIn = components["schemas"]["AcceptedSuggestion"];

/** Most pressing first, matching the API's own ordering. */
export const PRIORITIES: readonly TodoPriority[] = [
  "urgent",
  "high",
  "medium",
  "low",
];

/** The browser's zone: reminders and "tomorrow at 9" are meant where you are. */
export function browserTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

export function attachmentUrl(todoId: string, attachmentId: string): string {
  return `${env.VITE_API_BASE_URL}/api/v1/todos/${todoId}/attachments/${attachmentId}`;
}

// Poll fast while Claude is writing a draft, otherwise just keep due dates fresh.
const DRAFT_POLL_MS = 3_000;
const IDLE_POLL_MS = 60_000;

export function useTodosQuery() {
  return useQuery({
    queryKey: todoKeys.list(),
    queryFn: async (): Promise<Todo[]> => {
      const { data, error } = await api.GET("/api/v1/todos");
      if (error) throw error;
      return data;
    },
    refetchInterval: (query) =>
      query.state.data?.some((t) => t.status === "draft")
        ? DRAFT_POLL_MS
        : IDLE_POLL_MS,
  });
}

export function useTodoQuery(id: string) {
  return useQuery({
    queryKey: todoKeys.detail(id),
    queryFn: async (): Promise<Todo> => {
      const { data, error } = await api.GET("/api/v1/todos/{todo_id}", {
        params: { path: { todo_id: id } },
      });
      if (error) throw error;
      return data;
    },
    refetchInterval: (query) =>
      query.state.data?.status === "draft" ? DRAFT_POLL_MS : false,
  });
}

function useInvalidateTodos() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: todoKeys.all });
}

export function useCreateTodoMutation() {
  const invalidate = useInvalidateTodos();
  return useMutation({
    mutationFn: async (body: TodoIn): Promise<Todo> => {
      const { data, error } = await api.POST("/api/v1/todos", { body });
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export interface CaptureIn {
  text: string;
  images: File[];
  /** false = quick add: the first line becomes the title, no Claude job. */
  useClaude: boolean;
}

/** Pasted text + images → a todo (a draft that Claude fills in, unless `useClaude` is off). */
export function useCaptureTodoMutation() {
  const invalidate = useInvalidateTodos();
  return useMutation({
    mutationFn: async ({
      text,
      images,
      useClaude,
    }: CaptureIn): Promise<Todo> => {
      const form = new FormData();
      form.set("text", text);
      form.set("timezone", browserTimezone());
      form.set("use_claude", String(useClaude));
      for (const image of images) form.append("images", image, image.name);
      const { data, error, response } = await api.POST(
        "/api/v1/todos/capture",
        {
          // The generated body type models the fields; the wire format is the FormData itself.
          body: {} as never,
          bodySerializer: () => form,
        },
      );
      // A proxy in front of the API can reject the upload with an HTML 413 page, which has no
      // `detail` to show — say what happened instead of "Something went wrong".
      if (response.status === 413) {
        throw new Error(i18n.t("todos.capture.upload_too_large"));
      }
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useUpdateTodoMutation(id: string) {
  const invalidate = useInvalidateTodos();
  return useMutation({
    mutationFn: async (body: TodoUpdateIn): Promise<Todo> => {
      const { data, error } = await api.PUT("/api/v1/todos/{todo_id}", {
        params: { path: { todo_id: id } },
        body,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useSetTodoDoneMutation() {
  const invalidate = useInvalidateTodos();
  return useMutation({
    mutationFn: async ({
      id,
      done,
    }: {
      id: string;
      done: boolean;
    }): Promise<Todo> => {
      const { data, error } = done
        ? await api.POST("/api/v1/todos/{todo_id}/done", {
            params: { path: { todo_id: id } },
          })
        : await api.POST("/api/v1/todos/{todo_id}/reopen", {
            params: { path: { todo_id: id } },
          });
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useSnoozeTodoMutation() {
  const invalidate = useInvalidateTodos();
  return useMutation({
    mutationFn: async ({
      id,
      minutes,
    }: {
      id: string;
      minutes: number;
    }): Promise<Todo> => {
      const { data, error } = await api.POST("/api/v1/todos/{todo_id}/snooze", {
        params: { path: { todo_id: id } },
        body: { minutes },
      });
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useDeleteTodoMutation() {
  const invalidate = useInvalidateTodos();
  return useMutation({
    mutationFn: async (id: string): Promise<void> => {
      const { error } = await api.DELETE("/api/v1/todos/{todo_id}", {
        params: { path: { todo_id: id } },
      });
      if (error) throw error;
    },
    onSuccess: invalidate,
  });
}

// The reminder ticker runs every 30 s; polling at the same pace keeps a reminder within a
// minute of its time.
const NOTIFICATION_POLL_MS = 30_000;

/** Fired reminders no tab has shown yet. */
export function useTodoNotificationsQuery() {
  return useQuery({
    queryKey: todoKeys.notifications(),
    queryFn: async (): Promise<TodoNotification[]> => {
      const { data, error } = await api.GET("/api/v1/todos/notifications");
      if (error) throw error;
      return data;
    },
    refetchInterval: NOTIFICATION_POLL_MS,
    refetchIntervalInBackground: true,
  });
}

export function useMarkNotificationDeliveredMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string): Promise<void> => {
      const { error } = await api.POST(
        "/api/v1/todos/notifications/{notification_id}/delivered",
        { params: { path: { notification_id: id } } },
      );
      if (error) throw error;
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: todoKeys.notifications() }),
  });
}

/** Have Claude propose todos from an AI action's latest report (comes back `pending`). */
export function useCreateTodoSuggestionsMutation() {
  return useMutation({
    mutationFn: async (aiActionId: string): Promise<TodoSuggestionBatch> => {
      const { data, error } = await api.POST("/api/v1/todos/suggestions", {
        body: { ai_action_id: aiActionId, timezone: browserTimezone() },
      });
      if (error) throw error;
      return data;
    },
  });
}

/** One batch of proposals; polls while Claude is still reading the report. */
export function useTodoSuggestionsQuery(id: string | null) {
  return useQuery({
    queryKey: todoKeys.suggestions(id ?? ""),
    queryFn: async (): Promise<TodoSuggestionBatch> => {
      const { data, error } = await api.GET(
        "/api/v1/todos/suggestions/{batch_id}",
        { params: { path: { batch_id: id ?? "" } } },
      );
      if (error) throw error;
      return data;
    },
    enabled: !!id,
    refetchInterval: (query) =>
      query.state.data?.status === "pending" ? DRAFT_POLL_MS : false,
  });
}

/** Create the accepted suggestions as todos; every other one is rejected. */
export function useAcceptTodoSuggestionsMutation(id: string) {
  const invalidate = useInvalidateTodos();
  return useMutation({
    mutationFn: async (
      accept: AcceptedSuggestionIn[],
    ): Promise<TodoSuggestionBatch> => {
      const { data, error } = await api.POST(
        "/api/v1/todos/suggestions/{batch_id}/accept",
        { params: { path: { batch_id: id } }, body: { accept } },
      );
      if (error) throw error;
      return data;
    },
    onSuccess: invalidate,
  });
}

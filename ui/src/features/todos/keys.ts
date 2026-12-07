/**
 * Query-key factory for todos. Everything hangs off `all`, so one invalidation refreshes the
 * list, the open todo and the reminder feed.
 */
export const todoKeys = {
  all: ["todos"] as const,
  list: () => [...todoKeys.all, "list"] as const,
  detail: (id: string) => [...todoKeys.all, "detail", id] as const,
  notifications: () => [...todoKeys.all, "notifications"] as const,
  suggestions: (id: string) => [...todoKeys.all, "suggestions", id] as const,
};

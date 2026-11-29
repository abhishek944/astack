import type { Todo } from "./types.js";

/** The tracked status changes that deserve an in-run reflection prompt. */
export type TodoTransitionKind = "completed" | "blocked-user" | "blocked-agent";

function blockedKind(dependentOn: Todo["dependentOn"]): TodoTransitionKind | undefined {
  if (dependentOn === "user-decision") return "blocked-user";
  if (dependentOn === "another-agent") return "blocked-agent";
  return undefined;
}

/**
 * Map one TodoUpdate state change to its reflection kind. Ordinary same-status
 * edits emit nothing, except a blocked task whose dependency changes class:
 * that is a genuinely new wait and needs its own reflection.
 */
export function todoTransition(
  previous: Pick<Todo, "status" | "dependentOn"> | undefined,
  todo: Pick<Todo, "status" | "dependentOn">,
): TodoTransitionKind | undefined {
  if (previous?.status === todo.status) {
    if (todo.status !== "blocked" || previous.dependentOn === todo.dependentOn) return undefined;
    const from = blockedKind(previous.dependentOn);
    const to = blockedKind(todo.dependentOn);
    return from === to ? undefined : to;
  }
  if (todo.status === "completed") return "completed";
  if (todo.status === "blocked") return blockedKind(todo.dependentOn);
  return undefined;
}

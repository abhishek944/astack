import type { Todo, TodoStatus } from "./types.js";
/** The tracked status changes that deserve an in-run reflection prompt. */
export type TodoTransitionKind = "completed" | "blocked-user" | "blocked-agent";
/**
 * Map one TodoUpdate status change to its reflection kind. A same-status edit
 * is not a transition, so ordinary progress updates never emit a prompt.
 */
export declare function todoTransition(previousStatus: TodoStatus | undefined, todo: Pick<Todo, "status" | "dependentOn">): TodoTransitionKind | undefined;

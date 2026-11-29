import type { Todo } from "./types.js";
/** The tracked status changes that deserve an in-run reflection prompt. */
export type TodoTransitionKind = "completed" | "blocked-user" | "blocked-agent";
/**
 * Map one TodoUpdate state change to its reflection kind. Ordinary same-status
 * edits emit nothing, except a blocked task whose dependency changes class:
 * that is a genuinely new wait and needs its own reflection.
 */
export declare function todoTransition(previous: Pick<Todo, "status" | "dependentOn"> | undefined, todo: Pick<Todo, "status" | "dependentOn">): TodoTransitionKind | undefined;

import type { Todo } from "./types.js";
type BlockedState = Pick<Todo, "status" | "dependentOn" | "blockedAt">;
export interface BlockedCounts {
    /** Blocked on a user response, approval, or permission. */
    user: number;
    /** Waiting on another agent's output or review. */
    agent: number;
    /** Legacy or unclassified blocked records; never counted as a user blocker. */
    unclassified: number;
}
/** Count blocked tasks by the dependency class the record actually stores. */
export declare function blockedDependencyCounts(todos: Array<Pick<Todo, "status" | "dependentOn">>): BlockedCounts;
/** Null for legacy records that never stored the transition time. */
export declare function blockedAgeMs(todo: Pick<Todo, "status" | "blockedAt">, now?: number): number | null;
/** Compact age such as `18h`; absent when the record stores no transition time. */
export declare function formatBlockedAge(ageMs: number | null): string | undefined;
export declare function blockedDependencyLabel(todo: Pick<Todo, "status" | "dependentOn">): string | undefined;
/** Compact header summary; the two dependency classes stay visibly separate. */
export declare function compactBlockedSummary(counts: BlockedCounts): string | undefined;
/** Row suffix such as `blocked on you · 18h`; active rows and a record with no stored age have none. */
export declare function blockedRowLabel(todo: BlockedState, now?: number): string | undefined;
/**
 * Read-only reconciliation block attached to a review that is already being
 * delivered. It never changes a record and never creates a wake of its own.
 * Linked decision questions are grouped so one answer can reconcile every task
 * that references it.
 */
export declare function blockedAuditPrompt(todos: Todo[], now?: number): string | undefined;
export {};

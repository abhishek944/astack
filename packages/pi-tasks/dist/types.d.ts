import type { TaskDependency } from "./dependency.js";
export type { TaskDependency } from "./dependency.js";
export type TodoStatus = "active" | "blocked" | "completed" | "closed" | "cancelled";
export interface Work {
    workId: string;
    workName: string;
    workInfo: string;
    createdAt: number;
    updatedAt: number;
}
/** One assignment's cumulative imported effort; absent measurement stays unknown. */
export interface DelegatedTime {
    reportPath: string;
    /** Worker checkout root used to validate cross-worktree reports. */
    reportRoot?: string;
    elapsedMs: number | null;
    workerSessionId?: string;
}
export interface TaskGoal {
    goal: string;
    criteria: string[];
    revision: number;
    /** Legacy stored human confirmation; no longer required or written. */
    confirmation?: {
        revision: number;
        questionId: string;
        answeredAt: string;
    };
}
/** Legacy stored closeout review evidence; no longer created or required. */
export interface CloseoutAttempt {
    questionId: string;
    batchTaskIds: string[];
    taskRevision: number;
    taskName: string;
    goal: TaskGoal;
    results: Array<{
        criterion: string;
        result: string;
        evidence: string;
    }>;
    limits: string;
    decision?: {
        approved: boolean;
        answeredAt: string;
        feedback: string;
    };
    workerClose?: "not-run-absent" | "unverified-absent" | "completed";
    workerCloseRequest?: {
        terminalId: string;
        turn: number;
        requestedAt: number;
    };
}
export interface WorkerClose {
    request?: {
        terminalId: string;
        turn: number;
        requestedAt: number;
    };
    outcome?: "not-run-absent" | "unverified-absent" | "completed";
}
export interface Todo {
    taskId: string;
    workId: string;
    taskName: string;
    /** Monotonic mutation identity for binding human decisions. */
    revision?: number;
    /** User-visible outcome and criteria. */
    goal?: TaskGoal;
    lifecycleDecisions?: Array<{
        action: "cancel" | "reopen";
        questionId: string;
        answeredAt: string;
        reason?: string;
    }>;
    /** Legacy closeout review history; retained for existing records only. */
    closeoutAttempts?: CloseoutAttempt[];
    /** Delegated worker `/close` request and outcome; the task may close without it. */
    workerClose?: WorkerClose;
    /** Name of the worktree assigned to this task, when applicable. */
    worktree?: string;
    /** Hidden coordination metadata: owner declaration, artifact paths, parent IDs, identifiers. Never shown as task text. */
    taskInfo: string;
    /** The only visible task text. Concise status update, not a goal or narrative. */
    finalThoughts?: string;
    status: TodoStatus;
    /** Current obstacle and resume condition; cleared when leaving blocked. */
    blockedReason?: string | null;
    /** The only two valid blocked dependencies; absent on nonblocked and legacy tasks. */
    dependentOn?: TaskDependency;
    /** When the current blocked state began; absent on legacy records, so age stays unknown. */
    blockedAt?: number;
    /** Linked browser decision for a user-decision blocker; shared questions are reconciled together. */
    decisionQuestionId?: string;
    completionPercent?: number | null;
    /** Accumulated measured time; missing/null means historical time is unknown. */
    elapsedMs?: number | null;
    delegatedTimes?: DelegatedTime[];
    /** Current interval start in the shared snapshot; cleared on process resume. */
    workingSince?: number;
    createdAt: number;
    updatedAt: number;
}
export interface WorkWithTodos extends Work {
    tasks: Todo[];
}
export type TaskEvent = {
    version: 1;
    type: "work-created";
    at: number;
    work: Work;
} | {
    version: 1;
    type: "work-updated";
    at: number;
    workId: string;
    patch: Partial<Pick<Work, "workName" | "workInfo">>;
} | {
    version: 1;
    type: "work-deleted";
    at: number;
    workId: string;
} | {
    version: 1;
    type: "todo-created";
    at: number;
    todo: Todo;
} | {
    version: 1;
    type: "todo-updated";
    at: number;
    taskId: string;
    patch: Partial<Pick<Todo, "taskName" | "taskInfo" | "finalThoughts" | "status" | "blockedReason" | "dependentOn" | "completionPercent">>;
} | {
    version: 1;
    type: "todo-time";
    at: number;
    taskId: string;
    elapsedMs: number;
} | {
    version: 1;
    type: "todo-delegated-time";
    at: number;
    taskId: string;
    source: DelegatedTime;
} | {
    version: 1;
    type: "todo-deleted";
    at: number;
    taskId: string;
};

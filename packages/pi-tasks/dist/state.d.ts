import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { DelegatedTime, Todo, TodoStatus, Work, WorkWithTodos } from "./types.js";
/** Legacy session entries are read once for migration, never written again. */
export declare const TASK_ENTRY_TYPE = "pi-tasks-state";
export declare const MAX_WORKS = 100;
export declare const MAX_TODOS = 500;
/** File-backed session state. Only the binding lives here, never an authoritative record cache. */
export declare class TaskState {
    private readonly onChange;
    private binding;
    /** An explicit working=false pause lasts until the next run boundary. */
    private autoTimingPaused;
    constructor(_pi: ExtensionAPI, onChange: () => void);
    get snapshotPath(): string;
    restore(ctx: ExtensionContext, freshFork?: boolean): void;
    private read;
    private change;
    listWorks(filter?: {
        workId?: string;
    }): WorkWithTodos[];
    listTodos(filter?: {
        taskId?: string;
        workId?: string;
        status?: TodoStatus;
    }): Todo[];
    getWork(workId: string): Work | undefined;
    getTodo(taskId: string): Todo | undefined;
    getFocusedTodo(): Todo | undefined;
    setAgentRunning(running: boolean): void;
    setWorking(taskId: string, working: boolean): void;
    clearWorking(): void;
    /**
     * Select the only eligible task when execution begins, so routine work needs
     * no separate working=true call. Explicit choices and pauses always win, and
     * timing starts only while the agent is actually running.
     */
    autoSelectWorking(): void;
    createWork(workName: string, workInfo: string): Work;
    updateWork(workId: string, patch: Partial<Pick<Work, "workName" | "workInfo">>): Work;
    deleteWork(workId: string): boolean;
    createTodo(input: {
        workId: string;
        taskName: string;
        taskInfo: string;
        goal: {
            goal: string;
            criteria: string[];
        };
        finalThoughts?: string;
        completionPercent?: number | null;
    }): Todo;
    setGoal(taskId: string, input: {
        goal: string;
        criteria: string[];
    }): Todo;
    updateTodo(taskId: string, patch: Partial<Pick<Todo, "taskName" | "taskInfo" | "finalThoughts" | "status" | "blockedReason" | "dependentOn" | "decisionQuestionId" | "completionPercent">> & {
        working?: boolean;
    }): Todo;
    /** Record the one worker /close request for a completed delegated task. */
    beginWorkerClose(taskId: string, terminalId: string, turn: number): Todo;
    /** Close a completed task after its worker /close was verified. */
    closeWorker(taskId: string, terminalId: string): Todo;
    /** Close a completed task whose worker is confirmed absent. */
    closeAbsent(taskId: string): Todo;
    applyHumanLifecycleDecision(taskId: string, expectedRevision: number, action: "cancel" | "reopen", questionId: string, answeredAt: string, reason?: string): Todo;
    /** Bind an assignment to one worktree; rebinding an existing task is forbidden. */
    setWorktree(taskId: string, worktree: string): void;
    removeUnstartedDelegatedTime(taskId: string, reportPath: string): void;
    setDelegatedTime(taskId: string, source: DelegatedTime): void;
    deleteTodo(taskId: string): boolean;
}

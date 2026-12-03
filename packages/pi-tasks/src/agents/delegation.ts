import { lstat, realpath } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { createTimingReport, inspectTimingReport, type TimingInspection } from "../delegated-time.js";
import { taskOwner } from "../ownership.js";
import type { TaskState } from "../state.js";
import { areTrackingToolsActive } from "../tracking.js";
import { TERMINAL_ID } from "./herdr.js";
import { delegateLink, withTerminalLink } from "./links.js";

// Structural contract duplicated in pi-herdr: no shared runtime module or task store.
interface Assignment { workId: string; taskId: string }
interface DelegationAPI {
  prepare(ctx: ExtensionContext, input: Assignment & { taskDir: string; reportRoot?: string }): Promise<{ reportPath: string }>;
  inspect(ctx: ExtensionContext, input: Assignment & { taskDir: string; reportPath: string }): Promise<TimingInspection>;
  attach(ctx: ExtensionContext, input: Assignment & { terminalId: string; monitorId: string; reportPath: string }): void;
  detach(ctx: ExtensionContext, input: { terminalId: string }): void;
  bindWorktree(ctx: ExtensionContext, input: Assignment & { worktree: string }): void;
  getWorktree(ctx: ExtensionContext, input: Assignment): string | undefined;
  discardUnstarted(ctx: ExtensionContext, input: Assignment & { reportPath: string }): Promise<void>;
  authorizeWorker(ctx: ExtensionContext, input: { taskId?: string; terminalId: string; action: "send" | "close-request" | "cleanup"; turn?: number }): void;
}
interface Discovery { version: 1; respond(api: DelegationAPI): void }

/** Task-owned state changes used by pi-herdr's lifecycle tools. */
export function registerDelegationBridge(pi: ExtensionAPI, state: TaskState): void {
  let current: { sessionId: string } | undefined;
  pi.on("session_start", (_event, ctx) => { current = { sessionId: ctx.sessionManager.getSessionId() }; });
  pi.on("session_shutdown", () => { current = undefined; });
  pi.events.on("pi-tasks:delegation-api", (data) => {
    const request = data as Partial<Discovery> | null;
    if (request?.version !== 1 || typeof request.respond !== "function" || !current) return;
    const binding = current;
    const requireCurrent = (ctx: ExtensionContext) => {
      if (current !== binding || ctx.sessionManager.getSessionId() !== binding.sessionId) throw new Error("The pi-tasks delegation bridge belongs to a replaced session. Discover it again from the current session.");
      if (!areTrackingToolsActive(pi)) throw new Error("Use agent tools in tracked main-conversation work, not /ask or /btw.");
    };
    const assignment = (ctx: ExtensionContext, input: Assignment) => {
      requireCurrent(ctx);
      const todo = state.getTodo(input.taskId);
      if (!todo || todo.workId !== input.workId || !state.listWorks({ workId: input.workId }).length || taskOwner(todo.taskInfo) !== "delegate") throw new Error("Use an existing task in this work with owner: delegate.");
      return todo;
    };
    request.respond({
      authorizeWorker(ctx, input) {
        requireCurrent(ctx);
        const todo = input.taskId ? state.getTodo(input.taskId) : undefined;
        const linked = todo ? delegateLink(todo.taskInfo)?.terminalId === input.terminalId : false;
        if (input.action === "cleanup") {
          if (todo?.status === "closed") return;
          if (!linked && input.turn === 0 && (!todo || todo.status === "active" || todo.status === "blocked" || todo.status === "cancelled")) return;
          throw new Error("Worker cleanup requires a closed task; only an unstarted, unattached partial worker can be cleaned earlier.");
        }
        if (!todo || !linked) throw new Error("The worker is not attached to this task.");
        if (input.action === "close-request") {
          if (todo.status !== "completed" || todo.workerClose?.request?.terminalId !== input.terminalId) throw new Error("Worker /close requires a completed task and a recorded TaskWorkerClose request.");
          return;
        }
        if (todo.status !== "active" && todo.status !== "blocked") throw new Error("Worker messages require an active or blocked task.");
      },
      getWorktree(ctx, input) {
        const todo = assignment(ctx, input);
        if (todo.status !== "active") throw new Error("Delegation requires an active task.");
        return todo.worktree;
      },
      bindWorktree(ctx, input) {
        const todo = assignment(ctx, input);
        if (todo.status !== "active") throw new Error("Delegation requires an active task.");
        state.setWorktree(input.taskId, input.worktree);
      },
      async discardUnstarted(ctx, input) {
        const todo = assignment(ctx, input);
        if (!todo.delegatedTimes?.some((item) => item.reportPath === input.reportPath)) throw new Error("Timing registration not found for this assignment.");
        try {
          await lstat(input.reportPath);
          throw new Error("Cannot discard a timing registration whose report exists.");
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        }
        assignment(ctx, input);
        state.removeUnstartedDelegatedTime(input.taskId, input.reportPath);
      },
      async prepare(ctx, input) {
        const todo = assignment(ctx, input);
        if (todo.status !== "active") throw new Error("Delegation requires an active task; explicitly reopen a closed or cancelled task first.");
        const reportRoot = await realpath(input.reportRoot ?? ctx.cwd);
        const reportPath = await createTimingReport(ctx, input.taskDir, input.workId, input.taskId, reportRoot);
        assignment(ctx, input);
        state.setDelegatedTime(input.taskId, { reportPath, reportRoot, elapsedMs: null });
        return { reportPath };
      },
      async inspect(ctx, input) {
        const todo = assignment(ctx, input);
        const source = todo.delegatedTimes?.find((item) => item.reportPath === input.reportPath);
        if (!source) {
          // A partial worker launched by an older version has a parent-created
          // placeholder but no registration until attach. Validate that file.
          return inspectTimingReport(ctx, input.taskDir, input.workId, input.taskId, input.reportPath);
        }
        if (dirname(source.reportPath) !== resolve(input.taskDir)) throw new Error("Timing report was not registered for this task directory.");
        try {
          const inspected = await inspectTimingReport(ctx, input.taskDir, input.workId, input.taskId, input.reportPath, source.reportRoot);
          assignment(ctx, input);
          return inspected;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT" || source.workerSessionId !== undefined) throw error;
          return { reportPath: source.reportPath, timing: "placeholder", workerSessionId: null };
        }
      },
      attach(ctx, input) {
        const todo = assignment(ctx, input);
        if (todo.status !== "active" && !(todo.status === "blocked" && todo.dependentOn === "another-agent" && delegateLink(todo.taskInfo)?.terminalId === input.terminalId)) throw new Error("Worker attachment requires an active task or the same already-attached worker.");
        if (!TERMINAL_ID.test(input.terminalId)) throw new Error("Use the terminalId returned by hc.");
        state.setDelegatedTime(input.taskId, { reportPath: input.reportPath, elapsedMs: null });
        state.updateTodo(input.taskId, { status: "blocked", blockedReason: "Waiting for the delegated agent. Resume when its output is available for inspection and verification.", dependentOn: "another-agent", taskInfo: withTerminalLink(todo.taskInfo, input.terminalId, input.monitorId) });
      },
      detach(ctx, input) {
        requireCurrent(ctx);
        if (!TERMINAL_ID.test(input.terminalId)) throw new Error("Use the terminalId returned by hc.");
        for (const todo of state.listTodos()) if (delegateLink(todo.taskInfo)?.terminalId === input.terminalId) state.updateTodo(todo.taskId, { taskInfo: withTerminalLink(todo.taskInfo) });
      },
    });
  });
}

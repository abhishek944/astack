import { randomUUID } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, sep } from "node:path";
import { StringEnum } from "@earendil-works/pi-ai";
import { DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES, formatSize, truncateHead } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { delegateLink, preservePaneLink } from "./agents/links.js";
import { blockedAgeMs, formatBlockedAge } from "./blocked.js";
import { DEPENDENCY_GUIDANCE, dependentOnLabel, TASK_DEPENDENCIES } from "./dependency.js";
import { formatCompletion, taskCompletion, workCompletion } from "./progress.js";
import { finalThoughtsFor } from "./thoughts.js";
import { formatTime, taskTime, workTime } from "./time.js";
import { renderTaskCall, renderTaskResult, taskResult } from "./tool-result.js";
import { areTrackingToolsActive } from "./tracking.js";
import { todoTransition } from "./transition.js";
const StatusSchema = StringEnum(["active", "blocked", "completed", "closed", "cancelled"]);
const STATUS_GUIDANCE = "A new task starts active with its visible goal. Use blocked only when the next step must wait for a user decision (a response, approval, or permission) or for another agent's output or review. Supply both blockedReason and dependentOn when moving a task to blocked; dependentOn accepts only \"user-decision\" or \"another-agent\". Unrelated blocked edits preserve both; leaving blocked clears both. Retain progress. Return blocked tasks to active when the dependency resolves and work resumes. If you conclude in conversation that a blocked dependency no longer exists, update the task record in that same turn; saying no input is needed without clearing or re-recording the blocker is a lifecycle defect. A task whose premise no longer holds must go through the human cancellation decision with the superseding reason rather than staying active or being marked completed. Classify an obstacle by who can clear it: when the next step needs the user to sign in or reconnect a browser profile, grant access, supply a missing identifier, or choose between options, blocked with user-decision is the correct status. When nobody can act on it yet, such as a provider outage or an internal tool defect, keep the task active, preserve safety, and report the unavailable dependency truthfully. Works are collections and have no status. A closed task is finished; close it only after verified completion, and cancel or reopen a closed or cancelled task only through an explicit human decision.";
const CompletionSchema = Type.Union([Type.Integer({ minimum: 0, maximum: 100 }), Type.Null()], {
    description: "AI-reported approximate task completion, not elapsed time or a status-to-percentage mapping. Use null for unknown; reserve 100 for verified completed status. Work progress is the equal average of non-cancelled tasks. Keep visible evidence in finalThoughts only for a significant change; never narrate progress in taskInfo.",
});
const BlockedReasonSchema = Type.Union([Type.String({ minLength: 1, maxLength: 10_000 }), Type.Null()], {
    description: "Required with dependentOn when creating a blocked task or entering blocked status. Explain the current dependency and what will unblock it. This is the visible Final thoughts for a blocked task, so do not duplicate it in finalThoughts. Omission preserves the current reason while blocked; leaving blocked clears it automatically.",
});
const DependencySchema = StringEnum(TASK_DEPENDENCIES, { description: DEPENDENCY_GUIDANCE });
const DecisionQuestionSchema = Type.String({ minLength: 1, description: "The pi-decisions questionId this user-decision blocker waits on. Set it when the blocker was presented with SubmitQuestion so a pending page can be re-armed or withdrawn and every linked task reconciled together. Only valid while blocked on user-decision; cleared automatically when the task leaves blocked or changes dependency class." });
const decisionTools = { reachesTools: () => ["SubmitQuestion", "WaitForAnswer"] };
const workerCloseTools = { reachesTools: () => ["AgentStatus", "MonitorList", "AgentSend", "AgentOutput"] };
const workerPresenceTools = { reachesTools: () => ["AgentList", "AgentStatus"] };
const NameSchema = Type.String({ minLength: 1, maxLength: 240 });
const WORK_INFO_GUIDANCE = "Write workInfo in normal prose with full sentences and spaces between words. Conversational brevity modes must not compress stored records or concatenate words.";
const TASK_INFO_GUIDANCE = "taskInfo is hidden coordination metadata for resumption: keep the owner declaration, canonical artifact paths, parent IDs, and necessary execution constraints. Do not restate the goal, narrate progress, or put visible updates there.";
const FINAL_THOUGHTS_GUIDANCE = "The user-visible result update, separate from any stored goal and criteria. Write one concise update, not a goal, history, list, or section. For a completed task, state the short actual result, the verification performed, and any remaining limits; do not omit it by habit. For an active task, update only when something significant changed; otherwise leave it unchanged with no filler. For a blocked task, blockedReason is the authoritative visible dependency; do not duplicate it. Never put owner declarations, terminal or monitor links, artifact paths, or parent IDs here.";
const WorkInfoSchema = Type.String({ minLength: 1, maxLength: 10_000, description: WORK_INFO_GUIDANCE });
const TaskInfoSchema = Type.String({ minLength: 1, maxLength: 10_000, description: TASK_INFO_GUIDANCE });
const FinalThoughtsSchema = Type.String({ description: FINAL_THOUGHTS_GUIDANCE });
export function registerTaskTools(pi, state) {
    pi.registerTool({
        name: "WorkCreate",
        label: "WorkCreate",
        description: `Create a session-scoped work item. Use detailed workInfo that preserves the goal, context, scope, constraints, decisions, and expected outcome. Works are collections of tasks and have no status. ${WORK_INFO_GUIDANCE}`,
        promptSnippet: "Create a session-scoped work item before starting substantial actionable work",
        promptGuidelines: [
            "Use WorkCreate for normal requests that start new work in the main conversation; never use it during /ask or /btw.",
            "Before creating work, use WorkList to avoid duplicating an existing work item.",
            WORK_INFO_GUIDANCE,
        ],
        parameters: Type.Object({
            workName: NameSchema,
            workInfo: WorkInfoSchema,
        }, { additionalProperties: false }),
        execute(_id, params) {
            const work = state.createWork(params.workName, params.workInfo);
            return Promise.resolve(taskResult(`Created work ${work.workId}: ${work.workName}`, "work-create", { workId: work.workId }));
        },
        renderCall: renderTaskCall("WorkCreate"),
        renderResult: renderTaskResult,
    });
    pi.registerTool({
        name: "WorkList",
        label: "WorkList",
        description: "List session-scoped works and their associated todos. Optional limit returns the newest N matching works after filtering, in chronological order; omitted returns all. Results include detailed workInfo, hidden taskInfo coordination metadata, and task final thoughts, and are truncated at 50KB or 2000 lines.",
        parameters: Type.Object({
            workId: Type.Optional(Type.String()),
            limit: Type.Optional(Type.Integer({ minimum: 1, description: "Return only the newest N matching works; omit for all." })),
        }, { additionalProperties: false }),
        execute(_id, params) {
            const matches = state.listWorks({ workId: params.workId });
            const works = params.limit === undefined ? matches : matches.slice(-params.limit);
            const summary = `Showing ${works.length} of ${matches.length} matching works`;
            return Promise.resolve(taskResult(bounded(`${summary}\n\n${formatWorks(works)}`), "work-list", { count: works.length, total: matches.length }, summary));
        },
        renderCall: renderTaskCall("WorkList"),
        renderResult: renderTaskResult,
    });
    pi.registerTool({
        name: "WorkUpdate",
        label: "WorkUpdate",
        description: `Update a work's name or detailed information as its scope or shared context changes. Works are collections of tasks and have no status. ${WORK_INFO_GUIDANCE}`,
        promptSnippet: "Update work context as its scope or shared decisions change",
        promptGuidelines: ["Use WorkUpdate when shared scope or context changes; keep execution status on tasks with TodoUpdate. It is not the record for a new user request: create that request's Todo first. Never update tracking during /ask or /btw.", WORK_INFO_GUIDANCE],
        parameters: Type.Object({
            workId: Type.String(),
            workName: Type.Optional(NameSchema),
            workInfo: Type.Optional(WorkInfoSchema),
        }, { additionalProperties: false, minProperties: 2 }),
        execute(_id, params) {
            const work = state.updateWork(params.workId, { workName: params.workName, workInfo: params.workInfo });
            return Promise.resolve(taskResult(`Updated work ${work.workId}: ${work.workName}`, "work-update", { workId: work.workId }));
        },
        renderCall: renderTaskCall("WorkUpdate"),
        renderResult: renderTaskResult,
    });
    pi.registerTool({
        name: "WorkDelete",
        label: "WorkDelete",
        description: "Delete a work together with its tasks that have no recorded work. A work holding any retained task is rejected; cancel its tasks through the explicit human decision path instead. Use only for mistaken records.",
        parameters: Type.Object({ workId: Type.String() }, { additionalProperties: false }),
        execute(_id, params) {
            const work = state.getWork(params.workId);
            if (!work)
                throw new Error(`Work ${params.workId} not found.`);
            const todoCount = state.listTodos({ workId: params.workId }).length;
            state.deleteWork(params.workId);
            return Promise.resolve(taskResult(`Deleted work ${params.workId} and ${todoCount} associated todo${todoCount === 1 ? "" : "s"}.`, "work-delete"));
        },
        renderCall: renderTaskCall("WorkDelete"),
        renderResult: renderTaskResult,
    });
    pi.registerTool({
        name: "TodoCreate",
        label: "TodoCreate",
        description: `Create a todo under an existing work, optionally reporting approximate completionPercent (0 for known unstarted work, null for unknown). For longer tasks, use TodoUpdate for interim estimates after roughly 5–10 meaningful working steps or a milestone; do not wait until completion. taskInfo must contain the required hidden coordination metadata and is never shown; the goal, criteria, and finalThoughts are visible. ${STATUS_GUIDANCE} ${TASK_INFO_GUIDANCE} ${FINAL_THOUGHTS_GUIDANCE}`,
        promptSnippet: "Create a todo for each distinct new actionable request before work",
        promptGuidelines: [
            "Use TodoCreate only under an existing work and only for actionable main-conversation work; never use it during /ask or /btw.",
            "Create a Todo for each distinct new actionable user request, including one added to an existing Work; reuse an existing Todo only when it owns the same outcome. Do not create one for each sentence, clarification, check, or tool call.",
            "For each new task, record its visible goal and acceptance criteria. The task starts active, and changing the goal later through TaskGoalUpdate needs no separate approval.",
            "Keep taskInfo to hidden coordination metadata and finalThoughts to the visible update. completionPercent is optional; estimate from actual progress, use null when unknown, and do not infer partial completion just from status. For longer tasks, report interim estimates through TodoUpdate after roughly 5–10 meaningful working steps or a milestone.",
            TASK_INFO_GUIDANCE,
            FINAL_THOUGHTS_GUIDANCE,
        ],
        parameters: Type.Object({
            workId: Type.String(),
            taskName: NameSchema,
            taskInfo: TaskInfoSchema,
            goal: Type.Object({ goal: Type.String({ minLength: 1 }), criteria: Type.Array(Type.String({ minLength: 1 }), { minItems: 1 }) }, { additionalProperties: false, description: "Visible task-specific goal and acceptance criteria. The task starts active; no separate goal approval is required." }),
            finalThoughts: Type.Optional(FinalThoughtsSchema),
            completionPercent: Type.Optional(CompletionSchema),
        }, { additionalProperties: false }),
        execute(_id, params) {
            const todo = state.createTodo({ workId: params.workId, taskName: params.taskName, taskInfo: params.taskInfo, goal: params.goal, finalThoughts: params.finalThoughts, completionPercent: params.completionPercent });
            return Promise.resolve(taskResult(`Created todo ${todo.taskId} under ${todo.workId}: ${todo.taskName} · ${formatCompletion(taskCompletion(todo))} [${todo.status}]`, "todo-create", { taskId: todo.taskId, workId: todo.workId, completionPercent: taskCompletion(todo) }));
        },
        renderCall: renderTaskCall("TodoCreate"),
        renderResult: renderTaskResult,
    });
    pi.registerTool({
        name: "TodoList",
        label: "TodoList",
        description: "List todos by task, work, or status. Optional limit returns the newest N matching todos after filtering, in chronological order; omitted returns all. Results include hidden taskInfo coordination metadata and visible final thoughts, and are truncated at 50KB or 2000 lines.",
        parameters: Type.Object({
            taskId: Type.Optional(Type.String()),
            workId: Type.Optional(Type.String()),
            status: Type.Optional(StatusSchema),
            limit: Type.Optional(Type.Integer({ minimum: 1, description: "Return only the newest N matching todos; omit for all." })),
        }, { additionalProperties: false }),
        execute(_id, params) {
            const matches = state.listTodos({ taskId: params.taskId, workId: params.workId, status: params.status });
            const todos = params.limit === undefined ? matches : matches.slice(-params.limit);
            const summary = `Showing ${todos.length} of ${matches.length} matching todos`;
            return Promise.resolve(taskResult(bounded(`${summary}\n\n${formatTodos(todos)}`), "todo-list", { count: todos.length, total: matches.length }, summary));
        },
        renderCall: renderTaskCall("TodoList"),
        renderResult: renderTaskResult,
    });
    pi.registerTool({
        name: "TodoUpdate",
        label: "TodoUpdate",
        description: `Update a todo's name, hidden coordination metadata, visible final thoughts, status, completionPercent, or working selection. Timing starts automatically for the only eligible active owner: self task when execution begins or when it becomes eligible, so routine work needs no working=true call. Set working=true only to switch between eligible tasks; it pauses any previously selected task. Set working=false to pause without changing status for the rest of the run. Timing is calculated automatically, never estimated. Delegated agents time their own local tasks; never select a parent delegate task. For longer tasks, include an optional completionPercent estimate after roughly 5–10 meaningful working steps or a milestone, not just at completion or in status-only updates. Use finalThoughts for significant visible evidence; use null when unknown and never increase a percentage without evidence. A status change clears an unsupplied thought, so state the new dependency through blockedReason or the completed verified result. Blocking retains progress. Reserve completed/100 for verified completion. ${STATUS_GUIDANCE} ${TASK_INFO_GUIDANCE} ${FINAL_THOUGHTS_GUIDANCE} Completing a delegate task with a still-linked Core worker returns a cleanup advisory only; it never sends commands or changes worker state.`,
        promptSnippet: "Keep todo status and visible final thoughts synchronized with active work",
        promptGuidelines: ["Mark the todo you are attempting active. An active owner: self task starts timing automatically when execution begins, so use working=true only to switch between eligible tasks, including when several are eligible; use working=false to pause for the rest of the run without a status change. Only one local task is timed; runtime idle and user waits pause automatically. Never update tracking during /ask or /btw.", "A completion cleanup advisory is informational only. Decide whether a real follow-up dependency remains; never treat it as permission to send /close, interrupt, or close a worker.", "Do not rename or broaden an existing Todo to absorb a distinct new user request; create a new Todo for it.", "During longer tasks, include an evidence-based completionPercent estimate after roughly 5–10 meaningful working steps or a milestone; do not wait until completion or only update status. Estimates remain optional: use null when unknown, and leave a percentage unchanged if there is no new evidence. Explain evidence in finalThoughts only when it is significant; only verified completed tasks may reach 100. Work completion is calculated automatically from tasks.", TASK_INFO_GUIDANCE, FINAL_THOUGHTS_GUIDANCE],
        parameters: Type.Object({
            taskId: Type.String(),
            taskName: Type.Optional(NameSchema),
            taskInfo: Type.Optional(TaskInfoSchema),
            finalThoughts: Type.Optional(FinalThoughtsSchema),
            blockedReason: Type.Optional(BlockedReasonSchema),
            dependentOn: Type.Optional(DependencySchema),
            decisionQuestionId: Type.Optional(DecisionQuestionSchema),
            status: Type.Optional(StatusSchema),
            completionPercent: Type.Optional(CompletionSchema),
            working: Type.Optional(Type.Boolean({ description: "Switch timing to this active owner: self task, or pause it for the rest of the run. Automatic timing already selects the only eligible task when a run begins, so use true only to switch between several eligible tasks. Selection switches away from the previously timed task. No timestamps or duration estimates are accepted." })),
        }, { additionalProperties: false, minProperties: 2 }),
        execute(_id, params) {
            if (params.working !== undefined && !areTrackingToolsActive(pi))
                throw new Error("Task timing is available only in tracked main-conversation work, not /ask or /btw.");
            const previous = state.getTodo(params.taskId);
            const taskInfo = params.taskInfo === undefined ? undefined : preservePaneLink(previous?.taskInfo ?? "", params.taskInfo);
            const todo = state.updateTodo(params.taskId, { taskName: params.taskName, taskInfo, finalThoughts: params.finalThoughts, status: params.status, blockedReason: params.blockedReason, dependentOn: params.dependentOn, decisionQuestionId: params.decisionQuestionId, completionPercent: params.completionPercent, working: params.working });
            const completedTransition = previous?.status !== "completed" && todo.status === "completed";
            const cleanupTerminalId = completedTransition ? delegateLink(todo.taskInfo)?.terminalId : undefined;
            const transition = todoTransition(previous, todo);
            const sharedDecisionTaskIds = state.listTodos({ status: "blocked" })
                .filter((other) => other.taskId !== todo.taskId && other.dependentOn === "user-decision"
                && todo.decisionQuestionId !== undefined && other.decisionQuestionId === todo.decisionQuestionId)
                .map((other) => other.taskId);
            const sharedDecision = sharedDecisionTaskIds.length
                ? ` Tasks ${sharedDecisionTaskIds.join(", ")} already wait on decision ${todo.decisionQuestionId}; one answer must reconcile every linked task.`
                : "";
            return Promise.resolve(taskResult(`Updated todo ${todo.taskId}: ${todo.taskName} · ${formatCompletion(taskCompletion(todo))} · ${formatTime(taskTime(todo))}${todo.workingSince === undefined ? "" : " running"} [${todo.status}]${sharedDecision}`, "todo-update", { taskId: todo.taskId, workId: todo.workId, status: todo.status, completionPercent: taskCompletion(todo), elapsedMs: taskTime(todo), working: todo.workingSince !== undefined, completedTransition, ...(todo.decisionQuestionId === undefined ? {} : { decisionQuestionId: todo.decisionQuestionId, sharedDecisionTaskIds }), ...(transition === undefined ? {} : { transition }), ...(cleanupTerminalId === undefined ? {} : { cleanupTerminalId }) }));
        },
        renderCall: renderTaskCall("TodoUpdate"),
        renderResult: renderTaskResult,
    });
    pi.registerTool({
        name: "TaskGoalUpdate",
        label: "TaskGoalUpdate",
        description: "Change a task's visible goal and acceptance criteria. The goal revision increases; no separate approval is required.",
        parameters: Type.Object({ taskId: Type.String(), goal: Type.String({ minLength: 1 }), criteria: Type.Array(Type.String({ minLength: 1 }), { minItems: 1 }) }, { additionalProperties: false }),
        execute(_id, params) {
            if (!areTrackingToolsActive(pi))
                throw new Error("Task lifecycle tools are available only in tracked main-conversation work.");
            const todo = state.setGoal(params.taskId, params);
            return Promise.resolve(taskResult("Task goal updated.", "goal-update", { taskId: todo.taskId, revision: todo.goal?.revision }));
        },
        renderCall: renderTaskCall("TaskGoalUpdate"),
        renderResult: renderTaskResult,
    });
    pi.registerTool({
        name: "TaskWorkerClose",
        label: "TaskWorkerClose",
        ...workerCloseTools,
        description: "For a completed task, start the live worker's /close once, then verify its completed retrospective after the existing Core monitor wakes. Never replay an uncertain request.",
        parameters: Type.Object({ taskId: Type.String(), terminalId: Type.String(), action: StringEnum(["start", "verify"]), retrospectivePath: Type.Optional(Type.String()) }, { additionalProperties: false }),
        executionMode: "sequential",
        async execute(_id, params, _signal, _update, ctx) {
            if (!areTrackingToolsActive(pi))
                throw new Error("Task lifecycle tools are available only in tracked main-conversation work.");
            const todo = state.getTodo(params.taskId);
            if (todo?.status !== "completed")
                throw new Error("Worker closeout requires a completed task.");
            const context = ctx;
            if (typeof context.executeTool !== "function" || !process.env.HC_TERMINAL_ID)
                throw new Error("Worker closeout requires the Core parent and agent tools.");
            const inspected = await context.executeTool("AgentStatus", { terminalId: params.terminalId });
            const worker = inspected.result.details?.data;
            if (inspected.isError || !worker || worker.address !== params.terminalId || worker.parent !== process.env.HC_TERMINAL_ID || worker.state !== "live" || worker.labels?.["pi.session"] !== ctx.sessionManager.getSessionId() || worker.labels?.["pi.task"] !== todo.taskId || !Number.isSafeInteger(worker.turn))
                throw new Error("Cannot verify the live worker's task and parent identity.");
            if (params.action === "start") {
                if (todo.workerClose?.request)
                    throw new Error("The worker close request was already recorded; inspect its outcome instead of replaying it.");
                if (worker.status?.state !== "done" && worker.status?.state !== "idle")
                    throw new Error("The task worker is not idle for /close.");
                const monitors = await context.executeTool("MonitorList", {});
                const entries = monitors.result.details?.monitors;
                if (monitors.isError || !Array.isArray(entries) || !entries.some((entry) => entry && typeof entry === "object" && entry.hcTerminalId === params.terminalId && entry.status === "running" && entry.subscriptionReady === true))
                    throw new Error("The worker's continuous Core monitor is not ready.");
                state.beginWorkerClose(todo.taskId, params.terminalId, Number(worker.turn));
                const sent = await context.executeTool("AgentSend", { terminalId: params.terminalId, message: "/close" });
                const receipt = sent.result.details?.data;
                if (sent.isError || receipt?.started !== true)
                    throw new Error("The /close request outcome is uncertain. Inspect the same worker and monitor; do not send it again blindly.");
                return taskResult("Worker /close requested. Wait for its existing monitor before verifying the retrospective.", "worker-close", { taskId: todo.taskId, status: "waiting" });
            }
            const request = todo.workerClose?.request;
            if (!request || request.terminalId !== params.terminalId)
                throw new Error("No matching worker /close request is recorded.");
            if (worker.status?.state !== "done" && worker.status?.state !== "idle" || Number(worker.turn) <= request.turn)
                throw new Error("The worker has not completed a new turn after /close.");
            if (!params.retrospectivePath || !isAbsolute(params.retrospectivePath) || basename(params.retrospectivePath) !== "improvements.md")
                throw new Error("Supply the worker's absolute improvements.md path.");
            const file = await realpath(params.retrospectivePath);
            let owned = false;
            for (const source of todo.delegatedTimes ?? []) {
                const root = await realpath(dirname(source.reportPath));
                const components = relative(root, file).split(sep);
                if (components.length === 4 && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(components[0]) && /^W[1-9][0-9]*$/.test(components[1]) && /^T[1-9][0-9]*$/.test(components[2]) && components[3] === "improvements.md" && (!source.workerSessionId || source.workerSessionId === components[0]))
                    owned = true;
            }
            if (!owned)
                throw new Error("The retrospective is not in this task's canonical delegated directory.");
            const info = await stat(file);
            const text = await readFile(file, "utf8");
            if (!info.isFile() || info.mtimeMs < request.requestedAt || !text.trim())
                throw new Error("The worker retrospective is missing, empty, or older than the close request.");
            if (!/\b(?:Completed|Blocked|Interrupted)\b/u.test(text) || !["Skill improvements", "Codebase improvements", "Documentation improvements", "Speed opportunities"].every((section) => text.toLowerCase().includes(section.toLowerCase())))
                throw new Error("The worker retrospective does not contain the required outcome and sections.");
            const output = await context.executeTool("AgentOutput", { terminalId: params.terminalId, lines: 200 });
            const workerOutput = output.result.details?.data?.output;
            const relativePath = relative(ctx.cwd, file);
            if (output.isError || typeof workerOutput !== "string" || (!workerOutput.includes(params.retrospectivePath) && !workerOutput.includes(relativePath)))
                throw new Error("The worker's completed output does not confirm this retrospective path.");
            const closed = state.closeWorker(todo.taskId, params.terminalId);
            return taskResult("Worker retrospective verified and task closed.", "worker-close", { taskId: closed.taskId, status: closed.status, workerClose: "completed" });
        },
        renderCall: renderTaskCall("TaskWorkerClose"),
        renderResult: renderTaskResult,
    });
    pi.registerTool({
        name: "TaskCloseoutFinalize",
        label: "TaskCloseoutFinalize",
        ...workerPresenceTools,
        description: "For a completed task, verify whether its worker is absent. If confirmed absent, close the task and record that /close was not run. A live worker must complete /close before closure; an unavailable presence check is not absence.",
        parameters: Type.Object({ taskId: Type.String() }, { additionalProperties: false }),
        executionMode: "sequential",
        async execute(_id, params, _signal, _update, ctx) {
            if (!areTrackingToolsActive(pi))
                throw new Error("Task lifecycle tools are available only in tracked main-conversation work.");
            const todo = state.getTodo(params.taskId);
            if (todo?.status !== "completed")
                throw new Error("Worker absence can be verified only for a completed task.");
            const context = ctx;
            if (typeof context.executeTool !== "function" || !process.env.HC_TERMINAL_ID)
                throw new Error("Cannot verify worker presence without the Core parent and AgentList tools.");
            const listed = await context.executeTool("AgentList", {});
            const list = listed.result.details;
            if (listed.isError || !Array.isArray(list?.data?.terminals))
                throw new Error("Worker presence is unknown; AgentList did not return a verified live-terminal list.");
            const terminals = list.data.terminals;
            const linked = delegateLink(todo.taskInfo)?.terminalId;
            for (const candidate of terminals) {
                if (!candidate || typeof candidate !== "object")
                    throw new Error("Worker presence is unknown; the Core terminal list was invalid.");
                const item = candidate;
                if (typeof item.address !== "string" || typeof item.state !== "string")
                    throw new Error("Worker presence is unknown; a Core terminal record was incomplete.");
                if (item.state !== "live")
                    continue;
                if (linked === item.address)
                    throw new Error("The linked worker is present and must complete /close before this task can close.");
                if (item.agent !== "pi" || item.parent !== process.env.HC_TERMINAL_ID)
                    continue;
                const inspected = await context.executeTool("AgentStatus", { terminalId: item.address });
                const data = inspected.result.details?.data;
                if (inspected.isError || !data?.labels || typeof data.labels !== "object")
                    throw new Error("Worker presence is unknown; a live Pi terminal could not be inspected.");
                const labels = data.labels;
                if (labels["pi.session"] === ctx.sessionManager.getSessionId() && labels["pi.task"] === todo.taskId)
                    throw new Error("The task's worker is present and must complete /close before this task can close.");
            }
            const closed = state.closeAbsent(todo.taskId);
            const workerClose = closed.workerClose?.outcome;
            return taskResult(workerClose === "unverified-absent" ? "Task closed; the worker is absent and the requested /close outcome is unverified." : "Task closed; the worker was absent and /close was not run.", "closeout-finalize", { taskId: closed.taskId, status: closed.status, workerClose });
        },
        renderCall: renderTaskCall("TaskCloseoutFinalize"),
        renderResult: renderTaskResult,
    });
    pi.registerTool({
        name: "TaskLifecycleDecision",
        label: "TaskLifecycleDecision",
        ...decisionTools,
        description: "Ask a human to explicitly cancel a task or reopen a closed or cancelled one. Supply reason when cancelling an obsolete or superseded task so the page and the recorded decision state why its premise no longer holds; this is the truthful human-authorized retirement, never a completion. Share the URL and yield while waiting. A cancellation requested from an active task is recorded as blocked on user-decision with this decisionQuestionId once the page is pending; rejecting it restores the task to active, and confirming cancels it. Resume with the same questionId and the same reason so the page identity stays valid. The task is unchanged until the human confirms.",
        parameters: Type.Object({ taskId: Type.String(), action: StringEnum(["cancel", "reopen"]), questionId: Type.Optional(Type.String()), reason: Type.Optional(Type.String({ minLength: 1, description: "Why the task should be retired or reopened. Recorded with the human decision and shown on the page; required in substance when cancelling because the task's premise no longer holds." })) }, { additionalProperties: false }),
        executionMode: "sequential",
        async execute(_id, params, _signal, _update, ctx) {
            if (!areTrackingToolsActive(pi))
                throw new Error("Task lifecycle tools are available only in tracked main-conversation work.");
            const todo = state.getTodo(params.taskId);
            if (!todo)
                throw new Error("An existing task is required.");
            if (params.action === "cancel" && (todo.status === "cancelled" || todo.status === "closed"))
                throw new Error("Task is already closed or cancelled.");
            if (params.action === "reopen" && todo.status !== "cancelled" && todo.status !== "closed")
                throw new Error("Only a closed or cancelled task can be reopened here.");
            if (params.reason !== undefined && params.action !== "cancel")
                throw new Error("A reason is accepted only for a cancellation decision.");
            const reason = params.reason?.trim();
            if (params.reason !== undefined && !reason)
                throw new Error("A cancellation reason must not be blank.");
            const settings = pi.getSettings?.();
            const config = settings && typeof settings === "object" ? settings["pi-decisions"] : undefined;
            if (config && typeof config === "object" && config.backend === "here.now")
                throw new Error("Task details are not authorized for public hosted delivery. Use a local decision backend.");
            const context = ctx;
            if (typeof context.executeTool !== "function")
                throw new Error("Human task decisions require Pi tool delegation support.");
            const currentRevision = todo.revision ?? 0;
            const presentedRevision = currentRevision;
            const decisionPattern = /^task-(cancel|reopen)-(T[1-9]\d*)-(\d+|undefined)-([a-f0-9-]{36})$/u;
            const questionId = params.questionId ?? `task-${params.action}-${todo.taskId}-${presentedRevision}-${randomUUID()}`;
            const parsed = decisionPattern.exec(questionId);
            if (!parsed || parsed[1] !== params.action || parsed[2] !== todo.taskId)
                throw new Error("This decision does not belong to this task and action.");
            const parsedRevision = parsed[3] === "undefined" ? 0 : Number(parsed[3]);
            // An active task is recorded blocked only after its page is confirmed
            // pending; rejection restores it. That block is the one accepted change
            // beyond the presented revision.
            const pendingBlock = currentRevision === parsedRevision + 1 && todo.status === "blocked"
                && todo.decisionQuestionId === questionId;
            if (currentRevision !== parsedRevision && !pendingBlock)
                throw new Error("The task changed since this decision was presented; request a new decision.");
            const presentedStatus = pendingBlock ? "active" : todo.status;
            const question = params.action === "cancel" ? `Cancel ${todo.taskId}?` : `Reopen ${todo.taskId}?`;
            const pageContent = [todo.taskName, `Current status: ${presentedStatus}`, ...(reason ? [`Reason: ${reason}`] : [])].join("\n");
            const submitted = await context.executeTool("SubmitQuestion", { questionId, mode: "single", question, content: [{ type: "text", text: pageContent }], options: [{ id: "confirm", label: params.action === "cancel" ? "Cancel task" : "Reopen task" }, { id: "reject", label: "Leave unchanged" }] });
            if (submitted.isError)
                throw new Error(`Could not present the task decision. Resume question ${questionId} after checking SubmitQuestion and its local backend.`);
            const checked = await context.executeTool("WaitForAnswer", { questionId });
            if (checked.isError)
                throw new Error(`Could not check the task decision. Resume question ${questionId} after checking WaitForAnswer and its watcher.`);
            const details = checked.result.details;
            if (details?.status === "waiting") {
                if (params.action === "cancel" && todo.status === "active") {
                    // blockedReason has an existing 10k record bound; keep the page reason
                    // intact while fitting the stored explanation to that boundary.
                    const pendingReason = reason === undefined ? "" : ` ${reason.length > 9000 ? `${reason.slice(0, 8999)}…` : reason}`;
                    state.updateTodo(todo.taskId, {
                        status: "blocked",
                        blockedReason: `Awaiting a human cancellation decision for ${todo.taskId} (question ${questionId}).${pendingReason}`,
                        dependentOn: "user-decision",
                        decisionQuestionId: questionId,
                        ...(todo.finalThoughts === undefined ? {} : { finalThoughts: todo.finalThoughts }),
                    });
                }
                return taskResult(`Waiting for a human decision: ${String(details.url ?? "URL unavailable")}. The task is recorded as waiting on this decision with dependentOn="user-decision". Resume with the same questionId${reason ? " and reason" : ""} once the human answers.`, "lifecycle-decision", { taskId: todo.taskId, questionId, reason, status: "waiting", url: details.url });
            }
            const answer = details?.answer;
            if (details?.status !== "answered" || answer?.questionId !== questionId || answer.sessionId !== ctx.sessionManager.getSessionId() || !Array.isArray(answer.selectedIds) || typeof answer.timestamp !== "string")
                throw new Error("The task decision was not a valid answer for this session.");
            if (answer.selectedIds.length !== 1 || answer.selectedIds[0] !== "confirm") {
                if (pendingBlock)
                    state.updateTodo(todo.taskId, { status: "active", ...(todo.finalThoughts === undefined ? {} : { finalThoughts: todo.finalThoughts }) });
                return taskResult("Task unchanged.", "lifecycle-decision", { taskId: todo.taskId, status: "rejected" });
            }
            const current = state.getTodo(todo.taskId);
            const currentRevisionNow = current?.revision ?? 0;
            if (!current || (currentRevisionNow !== parsedRevision && !pendingBlock))
                throw new Error("The task changed while the decision was waiting; request a new decision.");
            const updated = state.applyHumanLifecycleDecision(todo.taskId, currentRevisionNow, params.action, questionId, answer.timestamp, reason);
            return taskResult(`Task ${updated.taskId} is ${updated.status}.`, "lifecycle-decision", { taskId: updated.taskId, status: updated.status });
        },
        renderCall: renderTaskCall("TaskLifecycleDecision"),
        renderResult: renderTaskResult,
    });
    pi.registerTool({
        name: "TodoDelete",
        label: "TodoDelete",
        description: "Delete a task with no recorded work. A retained task cannot be deleted; cancel it through the explicit human decision instead.",
        parameters: Type.Object({ taskId: Type.String() }, { additionalProperties: false }),
        execute(_id, params) {
            const todo = state.getTodo(params.taskId);
            if (!todo)
                throw new Error(`Todo ${params.taskId} not found.`);
            state.deleteTodo(params.taskId);
            return Promise.resolve(taskResult(`Deleted todo ${params.taskId}: ${todo.taskName}`, "todo-delete"));
        },
        renderCall: renderTaskCall("TodoDelete"),
        renderResult: renderTaskResult,
    });
}
function formatWorks(works) {
    if (works.length === 0)
        return "No works found in this session.";
    return works.map((work) => [
        `${work.workId} ${work.workName} · ${formatCompletion(workCompletion(work))} · Time: ${formatTime(workTime(work))}`,
        `Work info:\n${work.workInfo}`,
        work.tasks.length ? `Todos:\n${formatTodos(work.tasks)}` : "Todos: none",
    ].join("\n")).join("\n\n---\n\n");
}
function formatTodos(todos) {
    if (todos.length === 0)
        return "No todos found.";
    return todos.map((todo) => {
        const dependency = dependentOnLabel(todo.dependentOn);
        const blockedAge = todo.status === "blocked" ? formatBlockedAge(blockedAgeMs(todo)) : undefined;
        const blockedSince = blockedAge === undefined ? "" : ` · ${blockedAge}`;
        const question = todo.status === "blocked" && todo.decisionQuestionId !== undefined ? `\nDecision question: ${todo.decisionQuestionId}` : "";
        const goal = todo.goal ? `\nGoal${todo.goal.confirmation?.revision === todo.goal.revision ? " (confirmed)" : ""}:\n${todo.goal.goal}\nAcceptance criteria:\n${todo.goal.criteria.map((criterion) => `- ${criterion}`).join("\n")}` : "";
        const closeouts = todo.closeoutAttempts?.map((attempt) => `\nCloseout ${attempt.questionId} (${attempt.decision ? attempt.decision.approved ? "approved" : "rejected" : "pending"}):\nGoal: ${attempt.goal.goal}\n${attempt.results.map((result) => `- ${result.criterion}\n  Result: ${result.result}\n  Evidence: ${result.evidence}`).join("\n")}\nLimits: ${attempt.limits}${attempt.decision?.feedback ? `\nFeedback: ${attempt.decision.feedback}` : ""}${attempt.workerClose ? `\nWorker close: ${attempt.workerClose}` : ""}`).join("") ?? "";
        return `${todo.taskId} [${todo.status}] ${todo.taskName} · ${formatCompletion(taskCompletion(todo))} · Time: ${formatTime(taskTime(todo))}${todo.workingSince === undefined ? "" : " (running)"}${goal}${closeouts}\nWork: ${todo.workId}${todo.worktree === undefined ? "" : `\nWorktree: ${todo.worktree}`}\nFinal thoughts:\n${finalThoughtsFor(todo) ?? "None recorded."}\n${dependency === undefined ? "" : `Dependent on: ${dependency}${blockedSince}\n`}${question}Task info (hidden coordination metadata):\n${todo.taskInfo}`;
    }).join("\n\n");
}
function bounded(text) {
    const result = truncateHead(text, { maxBytes: DEFAULT_MAX_BYTES, maxLines: DEFAULT_MAX_LINES });
    if (!result.truncated)
        return result.content;
    return `${result.content}\n\n[Output truncated: ${result.outputLines}/${result.totalLines} lines, ${formatSize(result.outputBytes)}/${formatSize(result.totalBytes)}.]`;
}

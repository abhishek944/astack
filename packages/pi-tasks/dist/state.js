import { readFileSync } from "node:fs";
import { isTaskDependency } from "./dependency.js";
import { taskOwner } from "./ownership.js";
import { taskCompletion } from "./progress.js";
import { emptySnapshot, readSnapshot, taskSnapshotPath, writeSnapshot } from "./snapshot.js";
import { safeSingleLine } from "./text.js";
/** Legacy session entries are read once for migration, never written again. */
export const TASK_ENTRY_TYPE = "pi-tasks-state";
export const MAX_WORKS = 100;
export const MAX_TODOS = 500;
/** File-backed session state. Only the binding lives here, never an authoritative record cache. */
export class TaskState {
    onChange;
    binding;
    /** An explicit working=false pause lasts until the next run boundary. */
    autoTimingPaused = false;
    constructor(_pi, onChange) {
        this.onChange = onChange;
    }
    get snapshotPath() {
        if (!this.binding)
            throw new Error("Task storage is not initialized for a Pi session.");
        return this.binding.path;
    }
    restore(ctx, freshFork = false) {
        const previous = this.binding;
        this.binding = undefined;
        const sessionId = ctx.sessionManager.getSessionId();
        const path = taskSnapshotPath(sessionId);
        const existing = readSnapshot(path, sessionId);
        if (!existing && previous?.sessionId === sessionId)
            throw new Error("The session task snapshot disappeared. Restore it before continuing; it will not be recreated from conversation history.");
        const snapshot = existing ?? emptySnapshot(sessionId, ctx.cwd);
        if (!existing && !freshFork) {
            // Import the old selected view exactly once. From now on tree navigation
            // never replays history. New fork identities never inherit parent tasks.
            for (const entry of legacyEntries(ctx)) {
                if (entry.type !== "custom" || entry.customType !== TASK_ENTRY_TYPE)
                    continue;
                const event = parseEvent(entry.data);
                if (!event)
                    continue;
                try {
                    applyEvent(snapshot, event);
                }
                catch { /* Keep malformed legacy entries out of the migrated view. */ }
            }
        }
        snapshot.cwd = ctx.cwd;
        const terminalId = process.env.HC_TERMINAL_ID;
        snapshot.terminalId = terminalId && /^(?:[A-Za-z0-9][A-Za-z0-9._-]*\/)?t[0-9a-z]+$/.test(terminalId) ? terminalId : undefined;
        // A resumed process cannot measure the previous process's unfinished interval.
        snapshot.agentRunning = false;
        snapshot.focusedTaskId = undefined;
        for (const todo of snapshot.todos)
            delete todo.workingSince;
        snapshot.updatedAt = Date.now();
        writeSnapshot(path, snapshot);
        this.binding = { sessionId, path };
        this.onChange();
    }
    read() {
        if (!this.binding)
            throw new Error("Task storage is not initialized for a Pi session.");
        const snapshot = readSnapshot(this.binding.path, this.binding.sessionId);
        if (!snapshot)
            throw new Error("The session task snapshot is missing. Restore the file before continuing.");
        return snapshot;
    }
    change(update) {
        const snapshot = this.read();
        const result = update(snapshot);
        snapshot.updatedAt = Date.now();
        writeSnapshot(this.snapshotPath, snapshot);
        this.onChange();
        return result;
    }
    listWorks(filter) {
        const snapshot = this.read();
        return snapshot.works.filter((work) => !filter?.workId || work.workId === filter.workId)
            .sort((left, right) => left.createdAt - right.createdAt)
            .map((work) => ({ ...work, tasks: snapshot.todos.filter((todo) => todo.workId === work.workId).sort((left, right) => left.createdAt - right.createdAt) }));
    }
    listTodos(filter) {
        return this.read().todos
            .filter((todo) => !filter?.taskId || todo.taskId === filter.taskId)
            .filter((todo) => !filter?.workId || todo.workId === filter.workId)
            .filter((todo) => !filter?.status || todo.status === filter.status)
            .sort((left, right) => left.createdAt - right.createdAt);
    }
    getWork(workId) { return this.read().works.find((work) => work.workId === workId); }
    getTodo(taskId) { return this.read().todos.find((todo) => todo.taskId === taskId); }
    getFocusedTodo() {
        const snapshot = this.read();
        return snapshot.todos.find((todo) => todo.taskId === snapshot.focusedTaskId);
    }
    setAgentRunning(running) {
        // Timing hooks run before storage initialization and after failed startup too.
        if (!this.binding)
            return;
        if (this.read().agentRunning === running)
            return;
        this.change((snapshot) => {
            if (!running)
                saveInterval(snapshot);
            snapshot.agentRunning = running;
            const todo = snapshot.todos.find((todo) => todo.taskId === snapshot.focusedTaskId);
            if (running && todo)
                todo.workingSince = Date.now();
        });
    }
    setWorking(taskId, working) {
        this.change((snapshot) => selectWorking(snapshot, taskId, working));
    }
    clearWorking() {
        // Every run boundary also ends an explicit pause.
        this.autoTimingPaused = false;
        if (!this.binding)
            return;
        if (!this.read().focusedTaskId)
            return;
        this.change((snapshot) => { saveInterval(snapshot); delete snapshot.focusedTaskId; });
    }
    /**
     * Select the only eligible task when execution begins, so routine work needs
     * no separate working=true call. Explicit choices and pauses always win, and
     * timing starts only while the agent is actually running.
     */
    autoSelectWorking() {
        if (!this.binding || this.autoTimingPaused)
            return;
        if (!soleEligibleTask(this.read()))
            return;
        this.change((snapshot) => {
            const taskId = soleEligibleTask(snapshot);
            if (taskId !== undefined)
                selectWorking(snapshot, taskId, true);
        });
    }
    createWork(workName, workInfo) {
        return this.change((snapshot) => {
            if (snapshot.works.length >= MAX_WORKS)
                throw new Error(`Maximum of ${MAX_WORKS} works reached.`);
            const now = Date.now();
            const work = { workId: `W${snapshot.nextWorkId++}`, workName: requiredName(workName, "workName"), workInfo: requiredText(workInfo, "workInfo"), createdAt: now, updatedAt: now };
            snapshot.works.push(work);
            return work;
        });
    }
    updateWork(workId, patch) {
        return this.change((snapshot) => {
            const work = snapshot.works.find((work) => work.workId === workId);
            if (!work)
                throw new Error(`Work ${workId} not found.`);
            const normalized = compactPatch({ workName: patch.workName === undefined ? undefined : requiredName(patch.workName, "workName"), workInfo: patch.workInfo === undefined ? undefined : requiredText(patch.workInfo, "workInfo") });
            if (Object.keys(normalized).length === 0)
                throw new Error("WorkUpdate requires at least one changed field.");
            Object.assign(work, normalized, { updatedAt: Date.now() });
            return work;
        });
    }
    deleteWork(workId) {
        return this.change((snapshot) => {
            if (!snapshot.works.some((work) => work.workId === workId))
                return false;
            if (snapshot.todos.some((todo) => todo.workId === workId && !isUnstartedTask(todo)))
                throw new Error("A Work holding retained tasks cannot be deleted; only a task with no recorded work may be removed.");
            if (snapshot.todos.some((todo) => todo.workId === workId && todo.taskId === snapshot.focusedTaskId)) {
                saveInterval(snapshot);
                delete snapshot.focusedTaskId;
            }
            snapshot.works = snapshot.works.filter((work) => work.workId !== workId);
            snapshot.todos = snapshot.todos.filter((todo) => todo.workId !== workId);
            return true;
        });
    }
    createTodo(input) {
        const { workId, taskName, taskInfo, goal, finalThoughts, completionPercent } = input;
        return this.change((snapshot) => {
            if (!snapshot.works.some((work) => work.workId === workId))
                throw new Error(`Work ${workId} not found.`);
            if (snapshot.todos.length >= MAX_TODOS)
                throw new Error(`Maximum of ${MAX_TODOS} todos reached.`);
            validateCompletion("active", completionPercent);
            const now = Date.now();
            const worktree = process.env.PI_WORKTREE_NAME;
            if (worktree !== undefined && !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(worktree))
                throw new Error("Invalid inherited worktree name.");
            const todo = { taskId: `T${snapshot.nextTaskId++}`, workId, taskName: requiredName(taskName, "taskName"), revision: 1, goal: normalizeGoal(goal, 1), ...(worktree === undefined ? {} : { worktree }), taskInfo: requiredText(taskInfo, "taskInfo"), finalThoughts: optionalThoughts(finalThoughts), status: "active",
                completionPercent: completionPercent ?? null, elapsedMs: 0, createdAt: now, updatedAt: now };
            snapshot.todos.push(todo);
            return todo;
        });
    }
    setGoal(taskId, input) {
        return this.change((snapshot) => {
            const todo = snapshot.todos.find((item) => item.taskId === taskId);
            if (!todo)
                throw new Error("Goal updates require an existing task.");
            const next = normalizeGoal(input, (todo.goal?.revision ?? 0) + 1);
            if (todo.goal && todo.goal.goal === next.goal && JSON.stringify(todo.goal.criteria) === JSON.stringify(next.criteria))
                return todo;
            if (todo.status !== "active" && todo.status !== "blocked")
                throw new Error("Return the task to active before changing its goal.");
            if (snapshot.focusedTaskId === taskId) {
                saveInterval(snapshot);
                delete snapshot.focusedTaskId;
            }
            todo.goal = next;
            todo.revision = (todo.revision ?? 0) + 1;
            todo.updatedAt = Date.now();
            return todo;
        });
    }
    updateTodo(taskId, patch) {
        if (patch.working === false)
            this.autoTimingPaused = true;
        const todo = this.change((snapshot) => {
            const current = snapshot.todos.find((todo) => todo.taskId === taskId);
            if (!current)
                throw new Error(`Todo ${taskId} not found.`);
            const status = patch.status ?? current.status;
            if (current.status === "closed" && (status !== "closed" || patch.taskInfo === undefined || patch.taskName !== undefined || patch.finalThoughts !== undefined || patch.blockedReason !== undefined || patch.dependentOn !== undefined || patch.decisionQuestionId !== undefined || patch.completionPercent !== undefined || patch.working !== undefined))
                throw new Error("Reopen this closed task through an explicit human decision before editing it.");
            if (status === "closed" && current.status !== "completed" && current.status !== "closed")
                throw new Error("Close a task after its verified completion.");
            if (status === "cancelled" && current.status !== "cancelled")
                throw new Error("Cancellation requires explicit human authorization.");
            if (current.status === "cancelled" && status !== "cancelled")
                throw new Error("Reopening a cancelled task requires explicit human authorization.");
            const transitioned = status !== current.status;
            validateCompletion(status, patch.completionPercent);
            const blockedReason = normalizeBlockedReason(status, patch.blockedReason, current);
            const dependency = normalizeDependency(status, patch.dependentOn, current);
            const dependencyCleared = (patch.dependentOn !== undefined || transitioned) && dependency === undefined;
            const decisionQuestionId = normalizeDecisionQuestionId(status, dependency, patch.decisionQuestionId, current);
            const decisionQuestionCleared = status !== "blocked" || dependency !== "user-decision";
            // A different blocked class is a new wait, so its age starts now; an
            // unrelated edit to a blocked record preserves the recorded start.
            const blockedClassChanged = status === "blocked"
                && (current.status !== "blocked" || current.dependentOn !== dependency);
            const normalized = compactPatch({
                taskName: patch.taskName === undefined ? undefined : requiredName(patch.taskName, "taskName"),
                taskInfo: patch.taskInfo === undefined ? undefined : requiredText(patch.taskInfo, "taskInfo"),
                finalThoughts: optionalThoughts(patch.finalThoughts),
                status: patch.status,
                blockedReason: patch.blockedReason !== undefined || transitioned ? blockedReason : undefined,
                dependentOn: patch.dependentOn !== undefined && dependency !== undefined ? dependency : undefined,
                decisionQuestionId: decisionQuestionId === undefined ? undefined : decisionQuestionId,
                completionPercent: patch.completionPercent,
            });
            if (Object.keys(normalized).length === 0 && patch.working === undefined && patch.finalThoughts === undefined)
                throw new Error("TodoUpdate requires at least one changed field.");
            const effective = { ...current, ...normalized };
            const canWork = effective.status === "active" && taskOwner(effective.taskInfo) === "self";
            if (patch.working === true && !canWork)
                throw new Error("working=true requires an active task with owner: self in this session.");
            if (snapshot.focusedTaskId === taskId && (!canWork || patch.working === false)) {
                saveInterval(snapshot);
                delete snapshot.focusedTaskId;
            }
            const changed = (patch.taskName !== undefined && normalized.taskName !== current.taskName)
                || (patch.taskInfo !== undefined && normalized.taskInfo !== current.taskInfo)
                || (patch.finalThoughts !== undefined && optionalThoughts(patch.finalThoughts) !== current.finalThoughts)
                || transitioned
                || (patch.blockedReason !== undefined && blockedReason !== current.blockedReason)
                || (patch.dependentOn !== undefined && dependency !== current.dependentOn)
                || (patch.decisionQuestionId !== undefined && decisionQuestionId !== current.decisionQuestionId)
                || (patch.completionPercent !== undefined && patch.completionPercent !== current.completionPercent);
            Object.assign(current, normalized, { updatedAt: Date.now() });
            if (changed)
                current.revision = (current.revision ?? 0) + 1;
            if (dependencyCleared)
                delete current.dependentOn;
            if (decisionQuestionCleared)
                delete current.decisionQuestionId;
            if (status === "blocked") {
                if (blockedClassChanged)
                    current.blockedAt = Date.now();
            }
            else
                delete current.blockedAt;
            // A new status is a new statement. Keep an explicitly supplied thought;
            // otherwise drop the old one so blocked, resumed, and completed rows never
            // show a stale message from the previous state. A completion without a
            // thought stays honestly empty for historical callers.
            if (patch.finalThoughts !== undefined) {
                const thoughts = optionalThoughts(patch.finalThoughts);
                if (thoughts === undefined)
                    delete current.finalThoughts;
                else
                    current.finalThoughts = thoughts;
            }
            else if (transitioned) {
                delete current.finalThoughts;
            }
            current.completionPercent = taskCompletion(current);
            if (patch.working !== undefined)
                selectWorking(snapshot, taskId, patch.working);
            return current;
        });
        // Becoming the only eligible task during a run is the moment its work begins.
        this.autoSelectWorking();
        return todo;
    }
    /** Record the one worker /close request for a completed delegated task. */
    beginWorkerClose(taskId, terminalId, turn) {
        return this.change((snapshot) => {
            const todo = snapshot.todos.find((item) => item.taskId === taskId);
            if (todo?.status !== "completed")
                throw new Error("Worker /close requires a completed task.");
            if (todo.workerClose?.request)
                throw new Error("A worker close request was already recorded; inspect its outcome rather than sending it again.");
            todo.workerClose = { ...todo.workerClose, request: { terminalId, turn, requestedAt: Date.now() } };
            todo.revision = (todo.revision ?? 0) + 1;
            todo.updatedAt = Date.now();
            return todo;
        });
    }
    /** Close a completed task after its worker /close was verified. */
    closeWorker(taskId, terminalId) {
        return this.change((snapshot) => {
            const todo = snapshot.todos.find((item) => item.taskId === taskId);
            if (todo?.status !== "completed" || todo.workerClose?.request?.terminalId !== terminalId)
                throw new Error("A verified worker /close is required before this task can close.");
            todo.workerClose = { ...todo.workerClose, outcome: "completed" };
            todo.status = "closed";
            todo.completionPercent = 100;
            todo.revision = (todo.revision ?? 0) + 1;
            todo.updatedAt = Date.now();
            return todo;
        });
    }
    /** Close a completed task whose worker is confirmed absent. */
    closeAbsent(taskId) {
        return this.change((snapshot) => {
            const todo = snapshot.todos.find((item) => item.taskId === taskId);
            if (todo?.status !== "completed")
                throw new Error("Worker absence can be verified only for a completed task.");
            todo.workerClose = { ...todo.workerClose, outcome: todo.workerClose?.request ? "unverified-absent" : "not-run-absent" };
            todo.status = "closed";
            todo.completionPercent = 100;
            todo.revision = (todo.revision ?? 0) + 1;
            todo.updatedAt = Date.now();
            return todo;
        });
    }
    applyHumanLifecycleDecision(taskId, expectedRevision, action, questionId, answeredAt, reason) {
        const decided = this.change((snapshot) => {
            const todo = snapshot.todos.find((item) => item.taskId === taskId);
            if (!todo || (todo.revision ?? 0) !== expectedRevision)
                throw new Error("Task changed since the decision was presented; request a new decision.");
            if (action === "cancel" && (todo.status === "cancelled" || todo.status === "closed"))
                throw new Error("Task is already closed or cancelled.");
            if (action === "reopen" && todo.status !== "cancelled" && todo.status !== "closed")
                throw new Error("Only a closed or cancelled task can be reopened here.");
            if (snapshot.focusedTaskId === taskId) {
                saveInterval(snapshot);
                delete snapshot.focusedTaskId;
            }
            const recordedReason = reason?.trim();
            todo.status = action === "cancel" ? "cancelled" : "active";
            todo.lifecycleDecisions = [...(todo.lifecycleDecisions ?? []), { action, questionId, answeredAt, ...(recordedReason ? { reason: recordedReason } : {}) }];
            todo.blockedReason = null;
            delete todo.dependentOn;
            delete todo.blockedAt;
            delete todo.decisionQuestionId;
            delete todo.finalThoughts;
            if (todo.completionPercent === 100)
                todo.completionPercent = null;
            todo.revision = (todo.revision ?? 0) + 1;
            todo.updatedAt = Date.now();
            return todo;
        });
        // Reopened work resumes timing when it is the only eligible task.
        if (action === "reopen")
            this.autoSelectWorking();
        return decided;
    }
    /** Bind an assignment to one worktree; rebinding an existing task is forbidden. */
    setWorktree(taskId, worktree) {
        if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(worktree))
            throw new Error("Invalid worktree name.");
        const inherited = process.env.PI_WORKTREE_NAME;
        if (inherited !== undefined && inherited !== worktree)
            throw new Error("A worker cannot bind a task to a different worktree.");
        this.change((snapshot) => {
            const todo = snapshot.todos.find((item) => item.taskId === taskId);
            if (!todo)
                throw new Error(`Todo ${taskId} not found.`);
            if (todo.worktree !== undefined && todo.worktree !== worktree)
                throw new Error("Task is already bound to a different worktree.");
            todo.worktree = worktree;
            todo.revision = (todo.revision ?? 0) + 1;
            todo.updatedAt = Date.now();
        });
    }
    removeUnstartedDelegatedTime(taskId, reportPath) {
        this.change((snapshot) => {
            const todo = snapshot.todos.find((item) => item.taskId === taskId);
            const source = todo?.delegatedTimes?.find((item) => item.reportPath === reportPath);
            if (!todo || taskOwner(todo.taskInfo) !== "delegate" || !source)
                throw new Error("Timing registration not found for this delegated task.");
            if (source.workerSessionId !== undefined || source.elapsedMs !== null)
                throw new Error("Cannot remove measured delegated timing.");
            todo.delegatedTimes = todo.delegatedTimes?.filter((item) => item.reportPath !== reportPath);
            if (!todo.delegatedTimes?.length)
                delete todo.delegatedTimes;
        });
    }
    setDelegatedTime(taskId, source) {
        this.change((snapshot) => {
            const todo = snapshot.todos.find((todo) => todo.taskId === taskId);
            if (!todo || taskOwner(todo.taskInfo) !== "delegate")
                throw new Error("Delegated timing requires an existing owner: delegate task.");
            if (!validDelegatedTime(source))
                throw new Error("Invalid delegated timing source.");
            const previous = todo.delegatedTimes?.find((entry) => entry.reportPath === source.reportPath);
            if (previous?.workerSessionId && source.workerSessionId && previous.workerSessionId !== source.workerSessionId)
                throw new Error("Timing report belongs to another worker session.");
            if (previous?.reportRoot && source.reportRoot && previous.reportRoot !== source.reportRoot)
                throw new Error("Timing report root cannot change.");
            const workerSessionId = source.workerSessionId ?? previous?.workerSessionId;
            const reportRoot = source.reportRoot ?? previous?.reportRoot;
            const elapsedMs = source.workerSessionId === undefined && previous?.workerSessionId ? previous.elapsedMs : source.elapsedMs;
            todo.delegatedTimes = [...(todo.delegatedTimes ?? []).filter((entry) => entry.reportPath !== source.reportPath), { ...source, elapsedMs, ...(reportRoot === undefined ? {} : { reportRoot }), ...(workerSessionId === undefined ? {} : { workerSessionId }) }];
        });
    }
    deleteTodo(taskId) {
        return this.change((snapshot) => {
            const todo = snapshot.todos.find((item) => item.taskId === taskId);
            if (!todo)
                return false;
            if (!isUnstartedTask(todo))
                throw new Error("Retained tasks cannot be deleted; only a task with no recorded work may be removed.");
            if (snapshot.focusedTaskId === taskId) {
                saveInterval(snapshot);
                delete snapshot.focusedTaskId;
            }
            snapshot.todos = snapshot.todos.filter((todo) => todo.taskId !== taskId);
            return true;
        });
    }
}
/** An active, self-owned task is the only timing candidate. */
function soleEligibleTask(snapshot) {
    if (!snapshot.agentRunning || snapshot.focusedTaskId !== undefined)
        return undefined;
    const eligible = snapshot.todos.filter((todo) => todo.status === "active" && taskOwner(todo.taskInfo) === "self" && !todo.delegatedTimes?.length);
    return eligible.length === 1 ? eligible[0].taskId : undefined;
}
function saveInterval(snapshot) {
    const todo = snapshot.todos.find((todo) => todo.taskId === snapshot.focusedTaskId);
    if (!todo || todo.workingSince === undefined)
        return;
    todo.elapsedMs = (todo.elapsedMs ?? 0) + Math.max(0, Date.now() - todo.workingSince);
    delete todo.workingSince;
}
function selectWorking(snapshot, taskId, working) {
    const todo = snapshot.todos.find((todo) => todo.taskId === taskId);
    if (!todo)
        throw new Error(`Todo ${taskId} not found.`);
    if (!working) {
        if (snapshot.focusedTaskId === taskId) {
            saveInterval(snapshot);
            delete snapshot.focusedTaskId;
        }
        return;
    }
    if (todo.status !== "active" || taskOwner(todo.taskInfo) !== "self")
        throw new Error("working=true requires an active task with owner: self in this session.");
    if (snapshot.focusedTaskId === taskId)
        return;
    saveInterval(snapshot);
    snapshot.focusedTaskId = taskId;
    todo.elapsedMs ??= 0;
    if (snapshot.agentRunning)
        todo.workingSince = Date.now();
}
function legacyEntries(ctx) {
    const entries = ctx.sessionManager.getBranch();
    const tasks = entries.filter((entry) => entry.type === "custom" && entry.customType === TASK_ENTRY_TYPE);
    const parent = ctx.sessionManager.getHeader()?.parentSession;
    if (!parent || tasks.length === 0)
        return entries;
    const inherited = new Set();
    let contents;
    try {
        contents = readFileSync(parent, "utf8");
    }
    catch {
        throw new Error("Cannot distinguish inherited legacy tasks in this fork: restore its parent session file before migrating. Existing task history has not been changed.");
    }
    for (const line of contents.split("\n")) {
        if (!line.includes(TASK_ENTRY_TYPE))
            continue;
        try {
            const entry = JSON.parse(line);
            if (entry?.type === "custom" && entry.customType === TASK_ENTRY_TYPE)
                inherited.add(`${entry.id}:${entry.timestamp}`);
        }
        catch { /* A malformed parent line cannot be a valid inherited task event. */ }
    }
    return tasks.some((entry) => !inherited.has(`${entry.id}:${entry.timestamp}`)) ? entries : [];
}
/** Compatibility reducer used only when a session has no JSON task store yet. */
function applyEvent(snapshot, event) {
    switch (event.type) {
        case "work-created": {
            assertId(event.work.workId, "W");
            const work = { workId: event.work.workId, workName: requiredName(event.work.workName, "workName"), workInfo: requiredText(event.work.workInfo, "workInfo"), createdAt: event.work.createdAt, updatedAt: event.work.updatedAt };
            snapshot.works = [...snapshot.works.filter((item) => item.workId !== work.workId), work];
            snapshot.nextWorkId = Math.max(snapshot.nextWorkId, Number(work.workId.slice(1)) + 1);
            break;
        }
        case "work-updated": {
            const work = snapshot.works.find((work) => work.workId === event.workId);
            if (work)
                Object.assign(work, compactPatch({ workName: typeof event.patch.workName === "string" ? requiredName(event.patch.workName, "workName") : undefined, workInfo: event.patch.workInfo }), { updatedAt: event.at });
            break;
        }
        case "work-deleted":
            snapshot.works = snapshot.works.filter((work) => work.workId !== event.workId);
            snapshot.todos = snapshot.todos.filter((todo) => todo.workId !== event.workId);
            break;
        case "todo-created": {
            assertId(event.todo.taskId, "T");
            const status = restoredStatus(event.todo.status);
            if (!status)
                throw new Error("Malformed legacy task status.");
            const todo = { ...event.todo, taskName: requiredName(event.todo.taskName, "taskName"), taskInfo: requiredText(event.todo.taskInfo, "taskInfo"),
                finalThoughts: optionalThoughts(typeof event.todo.finalThoughts === "string" ? event.todo.finalThoughts : undefined), status,
                blockedReason: status === "blocked" ? restoredReason(event.todo.blockedReason) : null,
                ...(status === "blocked" && isTaskDependency(event.todo.dependentOn) ? { dependentOn: event.todo.dependentOn } : {}),
                completionPercent: taskCompletion({ ...event.todo, status }), elapsedMs: validElapsed(event.todo.elapsedMs) ? event.todo.elapsedMs : null, delegatedTimes: undefined, workingSince: undefined };
            if (snapshot.works.some((work) => work.workId === todo.workId))
                snapshot.todos = [...snapshot.todos.filter((item) => item.taskId !== todo.taskId), todo];
            snapshot.nextTaskId = Math.max(snapshot.nextTaskId, Number(todo.taskId.slice(1)) + 1);
            break;
        }
        case "todo-updated": {
            const todo = snapshot.todos.find((todo) => todo.taskId === event.taskId);
            if (!todo)
                break;
            const patch = event.patch;
            const status = restoredStatus(patch.status) ?? todo.status;
            const transitioned = status !== todo.status;
            const dependency = status === "blocked"
                ? patch.dependentOn !== undefined ? (isTaskDependency(patch.dependentOn) ? patch.dependentOn : todo.dependentOn) : todo.dependentOn
                : undefined;
            Object.assign(todo, compactPatch({ taskName: typeof patch.taskName === "string" ? requiredName(patch.taskName, "taskName") : undefined, taskInfo: patch.taskInfo, completionPercent: patch.completionPercent }), {
                status, blockedReason: status === "blocked" ? patch.blockedReason !== undefined ? restoredReason(patch.blockedReason) : todo.blockedReason : null, updatedAt: event.at,
            });
            if (dependency === undefined)
                delete todo.dependentOn;
            else
                todo.dependentOn = dependency;
            if (typeof patch.finalThoughts === "string") {
                const thoughts = optionalThoughts(patch.finalThoughts);
                if (thoughts === undefined)
                    delete todo.finalThoughts;
                else
                    todo.finalThoughts = thoughts;
            }
            else if (transitioned) {
                delete todo.finalThoughts;
            }
            todo.completionPercent = taskCompletion(todo);
            break;
        }
        case "todo-time": {
            const todo = snapshot.todos.find((todo) => todo.taskId === event.taskId);
            if (todo && validElapsed(event.elapsedMs))
                todo.elapsedMs = event.elapsedMs;
            break;
        }
        case "todo-delegated-time": {
            const todo = snapshot.todos.find((todo) => todo.taskId === event.taskId);
            if (todo && validDelegatedTime(event.source))
                todo.delegatedTimes = [...(todo.delegatedTimes ?? []).filter((source) => source.reportPath !== event.source.reportPath), { ...event.source }];
            break;
        }
        case "todo-deleted":
            snapshot.todos = snapshot.todos.filter((todo) => todo.taskId !== event.taskId);
            break;
    }
}
function restoredReason(value) { return typeof value === "string" && value.trim() ? value.trim() : null; }
function normalizeBlockedReason(status, supplied, current) {
    if (status !== "blocked") {
        if (supplied !== undefined && supplied !== null)
            throw new Error("blockedReason is only valid for blocked tasks.");
        return null;
    }
    if (supplied === undefined && current?.status === "blocked")
        return current.blockedReason ?? null;
    if (typeof supplied !== "string" || !supplied.trim())
        throw new Error("Blocked tasks require a nonempty blockedReason explaining the obstacle and what will allow work to resume.");
    const reason = supplied.trim();
    if (reason.length > 10_000)
        throw new Error("blockedReason must not exceed 10000 characters.");
    return reason;
}
function normalizeDependency(status, supplied, current) {
    if (status !== "blocked") {
        if (supplied !== undefined && supplied !== null)
            throw new Error("dependentOn is only valid for blocked tasks.");
        return undefined;
    }
    if (supplied === undefined && current?.status === "blocked")
        return current.dependentOn;
    if (!isTaskDependency(supplied))
        throw new Error("Blocked tasks require dependentOn=\"user-decision\" or dependentOn=\"another-agent\".");
    return supplied;
}
function normalizeDecisionQuestionId(status, dependency, supplied, current) {
    if (status !== "blocked" || dependency !== "user-decision") {
        if (supplied !== undefined)
            throw new Error("decisionQuestionId is only valid for a task blocked on user-decision.");
        return undefined;
    }
    if (supplied === undefined)
        return current.status === "blocked" && current.dependentOn === "user-decision" ? current.decisionQuestionId : undefined;
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/u.test(supplied))
        throw new Error("decisionQuestionId must be a pi-decisions question ID.");
    return supplied;
}
function validDelegatedTime(value) {
    return !!value && typeof value.reportPath === "string" && value.reportPath.length > 0
        && (value.reportRoot === undefined || (typeof value.reportRoot === "string" && value.reportRoot.length > 0))
        && (value.elapsedMs === null || validElapsed(value.elapsedMs))
        && (value.workerSessionId === undefined || (typeof value.workerSessionId === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(value.workerSessionId)));
}
function validElapsed(value) { return typeof value === "number" && Number.isSafeInteger(value) && value >= 0; }
function validateCompletion(status, value) {
    if (value === undefined || value === null)
        return;
    if (!Number.isInteger(value) || value < 0 || value > 100)
        throw new Error("completionPercent must be an integer from 0 to 100, or null for unknown.");
    if (value === 100 && status !== "completed" && status !== "closed")
        throw new Error("100% requires verified completion. Set status to completed after verification.");
    if ((status === "completed" || status === "closed") && value !== 100)
        throw new Error("Completed tasks have 100% progress. Reopen the task before reporting partial progress.");
}
function isUnstartedTask(todo) {
    return (todo.status === "active" || todo.status === "blocked") && (todo.elapsedMs ?? 0) === 0
        && !todo.delegatedTimes?.length && !todo.lifecycleDecisions?.length && !todo.closeoutAttempts?.length && !todo.workerClose;
}
function normalizeGoal(input, revision) {
    if (!Array.isArray(input.criteria) || input.criteria.length === 0)
        throw new Error("At least one acceptance criterion is required.");
    return { goal: requiredText(input.goal, "goal"), criteria: input.criteria.map((criterion) => requiredText(criterion, "criterion")), revision };
}
function requiredText(value, field) {
    const text = value.trim();
    if (!text)
        throw new Error(`${field} must not be empty.`);
    return text;
}
function requiredName(value, field) {
    const text = safeSingleLine(value);
    if (!text)
        throw new Error(`${field} must not be empty.`);
    return text;
}
/** Visible thoughts are one optional concise string; empty input clears it. */
function optionalThoughts(value) {
    if (value === undefined || value === null)
        return undefined;
    const text = value.trim();
    return text || undefined;
}
function compactPatch(patch) { return Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)); }
function assertId(id, prefix) {
    if (typeof id !== "string" || !new RegExp(`^${prefix}[1-9]\\d*$`).test(id) || !Number.isSafeInteger(Number(id.slice(1))))
        throw new Error(`Malformed ${prefix === "W" ? "work" : "todo"} ID.`);
}
function restoredStatus(value) {
    if (value === "planned" || value === "pending")
        return "active";
    if (value === "active" || value === "blocked" || value === "completed" || value === "cancelled")
        return value;
    return undefined;
}
function parseEvent(value) {
    if (!value || typeof value !== "object")
        return undefined;
    const candidate = value;
    if (candidate.version !== 1 || typeof candidate.type !== "string")
        return undefined;
    if (!["work-created", "work-updated", "work-deleted", "todo-created", "todo-updated", "todo-deleted", "todo-time", "todo-delegated-time"].includes(candidate.type))
        return undefined;
    return value;
}

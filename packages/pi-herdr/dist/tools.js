import { realpath } from "node:fs/promises";
import { dirname, isAbsolute } from "node:path";
import { Type } from "typebox";
import { cleanupBrowserForTask, prepareBrowserMode, recordBrowserTerminal, resumeBrowserDescriptor } from "./browser.js";
import { delegationAPI, requireMainWork } from "./delegation.js";
import { focusTerminal } from "./focus.js";
import { app, cliText, hc, nameWorkerTab, object, TERMINAL_ID, terminalTab } from "./herdr.js";
import { ensureCoreSubscription, inspectOwnedWorker } from "./startup.js";
import { deriveTaskDir, validateTaskDir } from "./task-dir.js";
import { renderTaskCall, renderTaskResult, taskResult } from "./tool-result.js";
import { acquireWorktree, releaseWorktree } from "./worktree.js";
import { readWorktreeMetadata, writeWorktreeMetadata } from "./worktree-metadata.js";
const TerminalId = Type.String({ pattern: TERMINAL_ID.source, description: "Actual Core terminal address returned by hc, such as t7 or machine/t7. Not an app pane ID or name." });
const Browser = Type.Union([
    Type.Object({ mode: Type.Literal("isolated") }, { additionalProperties: false }),
    Type.Object({ mode: Type.Literal("running") }, { additionalProperties: false }),
], { description: "Browse access for the new worker. Omitted means isolated: a task-owned headless Aside profile and separate Browse relay are provisioned. running reuses the already connected Browse MCP with selection by agent instructions; it creates no profile and never falls back." });
const Target = Type.Object({ terminalId: TerminalId }, { additionalProperties: false });
const CLOSE_INPUT_REQUEST = /^(?:\s*<hc\b[^>]*>)?\s*\/close\s*(?:<\/hc>)?\s*$/i;
const output = { outputSchema: Type.Object({}, { additionalProperties: true }) };
const nested = { reachesTools: () => ["MonitorCreate", "MonitorList", "MonitorStop"] };
const mutation = { annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true } };
const readOnly = { annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false } };
function monitorHost(ctx) {
    const host = ctx;
    if (typeof host.executeTool !== "function" || !["MonitorCreate", "MonitorList", "MonitorStop"].every((name) => host.tools?.some((tool) => tool.name === name))) {
        throw new Error("AgentCreate/Resume/Close require modern Pi nested calls and callable pi-loop-monitor tools.");
    }
    return host;
}
async function monitor(ctx, name, args, signal) {
    const outcome = object(await monitorHost(ctx).executeTool(name, args, { signal }));
    const details = object(object(outcome?.result)?.details);
    if (outcome?.isError !== false || !details || details.tone === "error") {
        const content = object(outcome?.result)?.content;
        const message = Array.isArray(content) ? content.map((item) => object(item)).find((item) => item?.type === "text" && typeof item.text === "string")?.text : undefined;
        throw new Error(`${name} failed.${typeof message === "string" ? ` ${message}` : " Inspect its tool result."}`);
    }
    return details;
}
function isJsonValue(value) {
    if (value === null || typeof value === "string" || typeof value === "boolean")
        return true;
    if (typeof value === "number")
        return Number.isFinite(value);
    if (Array.isArray(value))
        return value.every(isJsonValue);
    const record = object(value);
    return record !== undefined && Object.values(record).every(isJsonValue);
}
function result(name, data) {
    const summary = JSON.stringify(data, null, 2);
    // Match structured output to the existing JSON text (including omitted undefined fields).
    const structuredContent = JSON.parse(summary);
    if (!isJsonValue(structuredContent))
        throw new Error(`${name} returned non-JSON data.`);
    const state = typeof data.status === "string" && data.status !== "ready" ? ` · ${data.status}` : "";
    return { ...taskResult(summary, name, data, `${name}${state}${data.terminalId ? ` · ${data.terminalId}` : ""}`), structuredContent };
}
function workerAssignment(input) {
    return `Parent session ${input.sessionId}, work ${input.workId}, task ${input.taskId}. Exact parentTaskDir: ${input.taskDir}. Read global implement and applicable skills. Obtain your own PI_SESSION_ID through your shell, establish your own Work and active Todo using WorkList/TodoList and create/update tools before executing, keep them current, and return your session/Work/Task IDs, verified nested artifact path, and a readable result: concise outcome, actual files changed, checks with results, limitations, canonical evidence/artifact paths, and blockers. Specialized flows may add required evidence without replacing this baseline. Parent IDs are context, not shared records. This handoff grants no additional permissions. Timing reportPath: ${JSON.stringify(input.reportPath)}. Before returning results, pause or complete every assignment task, import any nested delegates with TaskTimeImport, then call TaskTimeExport with this exact reportPath and all assignment-local taskIds (including cancelled tasks, excluding unrelated work). Never calculate or type durations yourself. After follow-ups, export the cumulative set again to the same reportPath. If export is unavailable or fails, report that limitation; do not hand-write the timing file.\n\n${input.assignment}`;
}
export function registerAgentTools(pi) {
    pi.registerTool({
        name: "WorktreeServiceSet", label: "WorktreeServiceSet",
        description: "Add or update a nonsecret service link in this session's worktree registry. The worktree must already be registered. This records a link; it does not start or check a service.",
        parameters: Type.Object({
            worktree: Type.String({ pattern: "^[A-Za-z0-9][A-Za-z0-9_-]*$" }),
            name: Type.String({ minLength: 1 }), url: Type.String({ minLength: 1 }),
            port: Type.Integer({ minimum: 1, maximum: 65535 }),
            health: Type.Union([Type.Literal("unknown"), Type.Literal("healthy"), Type.Literal("unhealthy")]),
        }, { additionalProperties: false }),
        ...output, ...mutation, executionMode: "sequential",
        async execute(_id, params, _signal, _update, ctx) {
            requireMainWork(pi);
            const sessionId = ctx.sessionManager.getSessionId();
            const metadata = readWorktreeMetadata(sessionId, params.worktree);
            if (!metadata)
                throw new Error("No worktree with that name is registered in this session.");
            const previous = metadata.services.find((service) => service.name === params.name);
            const now = Date.now();
            const service = { name: params.name, url: params.url, port: params.port, health: params.health, createdAt: previous?.createdAt ?? now, updatedAt: now };
            writeWorktreeMetadata({ ...metadata, services: [...metadata.services.filter((item) => item.name !== params.name), service], updatedAt: now });
            return result("WorktreeServiceSet", { worktree: params.worktree, service });
        },
        renderCall: renderTaskCall("WorktreeServiceSet"), renderResult: renderTaskResult,
    });
    pi.registerTool({
        name: "AgentCreate", label: "AgentCreate",
        description: "Start interactive Pi through hc, verify native Pi readiness, and register MonitorCreate. Every worker receives Browse MCP: browser:{mode:'isolated'} is the default and provisions a task-owned headless Aside profile plus a separate Browse relay; browser:{mode:'running'} reuses the user's already connected Browse MCP with selection by agent instructions and creates no profile. DevTools MCP is internal provisioning only. Core-only by default: no Herdr app, space, tab or adoption label is needed. Derives and creates the canonical delegated-task directory from the host session and real Work/Task IDs: root callers omit parentTaskDir; delegated callers pass the exact parentTaskDir from their assignment. Requires a real Core parent (HC_TERMINAL_ID) and its liveness. Set present:true to also adopt the worker into its own dedicated visible task-named Herdr app tab; that app precheck fails before any worker is launched. Returns taskDir/reportPath, terminalId/monitorId, tabId only when presented, browser descriptor, and a prepared assignment with timing-export instructions; links the delegate badge and blocks the parent task. Sends NO assignment: confirm MonitorList shows the Core subscription ready, then AgentSend. onSignal reports worker changes; onDone means the monitor ended, not task completion. A post-launch failure returns status partial with the same handles and an AgentResume next step; it never relaunches automatically. No legacy TUI fallback, registry or recovery manager.",
        promptGuidelines: ["Prefer these agent tools over CLI for supported operations; use hc for missing process capabilities and herdr-app only for requested presentation or focus. Do not use the legacy herdr TUI CLI or require HERDR_ENV.", "Choose explicit provider/model/thinking/Fast through model-routing-policy. Create only authorized agents, never in /ask or /btw. Workers are Core-only unless the user or the active harness asks for app-presented workers; then pass present:true and preserve that task-named tab.", "Do not read PI_SESSION_ID or pre-create directories for AgentCreate; it derives and creates the delegated task directory. Pass parentTaskDir only from a delegated assignment.", "Use only browser:{mode:'isolated'} or browser:{mode:'running'}; omit browser for isolated. There is no off mode and no browserId/tabId input. Running mode never silently falls back; ambiguity or missing permission is for the worker to resolve by asking.", "If AgentCreate returns status partial, keep the returned handles and call AgentResume once the same worker is idle. Do not launch another worker. Confirm MonitorList shows the Core subscription ready before AgentSend and read actual output/files before completing tasks."],
        parameters: Type.Object({
            workId: Type.String({ pattern: "^W[1-9][0-9]*$" }), taskId: Type.String({ pattern: "^T[1-9][0-9]*$" }),
            parentTaskDir: Type.Optional(Type.String({ minLength: 1, description: "Exact parentTaskDir from your assignment when you are a delegated worker; AgentCreate appends this host's sessionId/workId/taskId below it. Omit in a root session to use repository var/<sessionId>/<workId>/<taskId>. Do not read the session ID or create the directory yourself." })),
            worktree: Type.Optional(Type.String({ pattern: "^[A-Za-z0-9][A-Za-z0-9_-]*$", description: "First Mate assigns a worktree name. Workers may only inherit their existing name." })),
            writeScope: Type.Optional(Type.Union([Type.Literal("source"), Type.Literal("artifacts")], { description: "Workers delegating within their worktree must select artifacts and assign only disjoint artifact writes." })),
            assignment: Type.String({ minLength: 1, maxLength: 32_000 }), provider: Type.String({ minLength: 1 }), model: Type.String({ minLength: 1 }),
            thinking: Type.String({ minLength: 1, description: "Explicit thinking level supported by the chosen model." }),
            fast: Type.Optional(Type.Boolean({ description: "Forward --fast only when requested and supported." })),
            browser: Type.Optional(Browser),
            present: Type.Optional(Type.Boolean({ description: "Adopt the new Core terminal into its own dedicated visible Herdr app tab named with taskId. Default false: Core-only, with no herdr-app call. Requires a running app that already shows the parent terminal in a space; that check happens before any worker is launched." })),
            onSignal: Type.String({ minLength: 1, maxLength: 10_000, description: "Instructions waking the parent on worker state changes. The monitor stays subscribed for follow-ups." }),
            onDone: Type.Optional(Type.String({ minLength: 1, maxLength: 10_000, description: "Instructions if the monitor process ends, not when the worker finishes. Omit for MonitorCreate's default recovery instruction." })),
        }, { additionalProperties: false }),
        ...output, ...nested, ...mutation, executionMode: "sequential",
        async execute(_id, params, signal, _update, ctx) {
            requireMainWork(pi);
            monitorHost(ctx);
            const tasks = delegationAPI(pi);
            const sessionId = ctx.sessionManager.getSessionId();
            const inheritedName = process.env.PI_WORKTREE_NAME;
            const inheritedPath = process.env.PI_WORKTREE_PATH;
            const worktreeName = params.worktree ?? inheritedName;
            if (!tasks.getWorktree || !tasks.discardUnstarted)
                throw new Error("AgentCreate requires the updated pi-tasks worktree and timing bridge.");
            const boundWorktree = tasks.getWorktree(ctx, { workId: params.workId, taskId: params.taskId });
            if (boundWorktree !== undefined && boundWorktree !== worktreeName)
                throw new Error("This task is already bound to a worktree; explicitly retain that worktree on retry.");
            if ((inheritedName === undefined) !== (inheritedPath === undefined))
                throw new Error("Incomplete inherited worktree identity.");
            if (inheritedName !== undefined && (params.worktree !== undefined && params.worktree !== inheritedName))
                throw new Error("A worker cannot select a different worktree.");
            if (inheritedName !== undefined && (await realpath(ctx.cwd) !== await realpath(inheritedPath) || params.writeScope !== "artifacts" || params.parentTaskDir === undefined))
                throw new Error("A worker may delegate only disjoint artifact writes beneath its parent task directory in the inherited worktree.");
            if (inheritedName === undefined && params.worktree !== undefined) {
                const mode = {};
                pi.events.emit("pi-firstmate:mode:probe", mode);
                if (mode.available !== true || mode.protocolVersion !== 1 || mode.effective !== true)
                    throw new Error("Only an active First Mate coordinator may select a worktree.");
                if (params.parentTaskDir !== undefined)
                    throw new Error("A direct assignment in another worktree must use that worktree's var root.");
            }
            let lease;
            let workerCwd = ctx.cwd;
            let reportPath;
            try {
                if (inheritedName === undefined && worktreeName !== undefined) {
                    lease = await acquireWorktree({ cwd: ctx.cwd, name: worktreeName, signal });
                    workerCwd = lease.path;
                }
                if (worktreeName !== undefined) {
                    if (!tasks.bindWorktree)
                        throw new Error("Worktree assignments require updated pi-tasks.");
                    tasks.bindWorktree(ctx, { workId: params.workId, taskId: params.taskId, worktree: worktreeName });
                }
                const taskDir = deriveTaskDir({ cwd: workerCwd, sessionId, workId: params.workId, taskId: params.taskId, parentTaskDir: params.parentTaskDir });
                ({ reportPath } = await tasks.prepare(ctx, { workId: params.workId, taskId: params.taskId, taskDir, reportRoot: workerCwd }));
                if (lease) {
                    const old = readWorktreeMetadata(sessionId, lease.name);
                    const now = Date.now();
                    writeWorktreeMetadata({ version: 1, sessionId, name: lease.name, path: lease.path, branch: lease.branch, baseBranch: lease.baseBranch,
                        status: "unknown", taskIds: [...new Set([...(old?.taskIds ?? []), params.taskId])], owner: { sessionId, workId: params.workId, taskId: params.taskId },
                        services: old?.services ?? [], createdAt: old?.createdAt ?? now, updatedAt: now });
                }
            }
            catch (error) {
                if (reportPath !== undefined)
                    await tasks.discardUnstarted(ctx, { workId: params.workId, taskId: params.taskId, reportPath });
                if (lease)
                    await releaseWorktree(lease);
                throw error;
            }
            if (reportPath === undefined)
                throw new Error("Timing registration did not return a report path.");
            const resolvedTaskDir = dirname(reportPath);
            const handles = { reportPath, taskDir: resolvedTaskDir, ...(worktreeName === undefined ? {} : { worktree: worktreeName, worktreePath: workerCwd }) };
            let phase = "parent";
            let launchAttempted = false;
            let browserDescriptor;
            let assignment = workerAssignment({ sessionId, workId: params.workId, taskId: params.taskId, taskDir: resolvedTaskDir, reportPath, assignment: params.assignment });
            try {
                const parentId = process.env.HC_TERMINAL_ID;
                if (!parentId || !TERMINAL_ID.test(parentId))
                    throw new Error("AgentCreate requires a real HC_TERMINAL_ID from Core, not HERDR_ENV or a fabricated variable.");
                const parent = await hc(["get", parentId], ctx.cwd, signal);
                if (parent.state !== "live")
                    throw new Error("The Core parent terminal is not live.");
                // Presentation is optional: the default Core path never talks to herdr-app, and the
                // precheck fails here so a missing app cannot leave a launched worker unaccounted for.
                const parentTab = params.present === true ? terminalTab(await app(["ls"], ctx.cwd, signal), parentId) : undefined;
                if (params.present === true && !parentTab)
                    throw new Error("Present was requested, but the parent Core terminal is not shown in a Herdr app space. Open the parent in the app, or omit present for a Core-only worker.");
                const browser = await prepareBrowserMode({ pi, cwd: workerCwd, sessionId, workId: params.workId, taskId: params.taskId, taskDir: resolvedTaskDir, mode: params.browser?.mode, signal });
                browserDescriptor = browser.descriptor;
                assignment = workerAssignment({ sessionId, workId: params.workId, taskId: params.taskId, taskDir: resolvedTaskDir, reportPath, assignment: `${browser.assignmentNote}\n\n${worktreeName === undefined ? "" : `Your worktree is ${worktreeName} at ${workerCwd}. Do not create nested worktrees or write outside it. Report any nonsecret service name, HTTP(S) URL, port and observed health to your parent, relaying through ancestors if needed, so the coordinator that created the worktree can register the link with WorktreeServiceSet. ${inheritedName === undefined ? "" : "This delegation is restricted to disjoint artifact writes; do not modify source files."}\n\n`}${params.assignment}` });
                const piEntry = process.argv[1];
                if (!piEntry || !isAbsolute(piEntry))
                    throw new Error("Cannot resolve this Pi host's absolute CLI entry point for Core startup.");
                // Core has its own PATH (which may not include NVM). Reuse this Pi host\'s Node and CLI.
                const args = ["run", "--bg", "--no-notify", "--parent", parentId, "--cwd", workerCwd];
                // A space label without a tab label asks the app to adopt this Core terminal into a NEW tab.
                if (parentTab)
                    args.push("--label", `herdr.space=${parentTab.spaceId}`);
                args.push("--label", `pi.task=${params.taskId}`, "--label", `pi.session=${sessionId}`, "--label", `pi.work=${params.workId}`, "--label", `pi.taskdir=${resolvedTaskDir}`);
                if (worktreeName !== undefined)
                    args.push("--label", `pi.worktree=${worktreeName}`, "--label", `pi.worktree.path=${workerCwd}`);
                if (lease)
                    args.push("--label", `pi.worktree.lock=${lease.lockDir}`, "--label", `pi.worktree.token=${lease.token}`);
                args.push("--");
                if (worktreeName !== undefined)
                    args.push("/usr/bin/env", `PI_WORKTREE_NAME=${worktreeName}`, `PI_WORKTREE_PATH=${workerCwd}`);
                args.push(process.execPath, piEntry, "--provider", params.provider, "--model", params.model, "--thinking", params.thinking);
                if (params.fast)
                    args.push("--fast");
                args.push(...browser.workerArgs);
                phase = "launch";
                launchAttempted = true;
                const created = await hc(args, ctx.cwd, signal, 45_000);
                const terminalId = created.address;
                if (typeof terminalId !== "string" || !TERMINAL_ID.test(terminalId))
                    throw new Error("hc returned no valid terminal address.");
                handles.terminalId = terminalId;
                await recordBrowserTerminal(resolvedTaskDir, terminalId);
                // Event-driven and bounded, not a sleep/poll loop. No assignment is sent to a booting Pi.
                phase = "readiness";
                await hc(["wait", terminalId, "--timeout", "30"], ctx.cwd, signal, 35_000);
                const ready = await hc(["get", terminalId], ctx.cwd, signal);
                const status = object(ready.status);
                if (ready.state !== "live" || status?.app !== "pi" || status.state !== "idle")
                    throw new Error("Pi is not ready for input. Inspect AgentOutput for startup, trust, or login prompts before sending work.");
                phase = "presentation";
                if (parentTab)
                    handles.tabId = await nameWorkerTab({ terminalId, spaceId: parentTab.spaceId, parentTabId: parentTab.tabId, taskId: params.taskId, cwd: ctx.cwd, signal });
                phase = "monitor";
                const watched = await monitor(ctx, "MonitorCreate", { hcTerminalId: terminalId, description: `Agent ${params.taskId} (${terminalId})`, timeout: 0,
                    onSignal: `${params.onSignal}\nWhen worker output is available, call TaskTimeImport for taskId ${params.taskId} to import measured effort from its timing report. Timing import does not verify or complete the task.`, ...(params.onDone === undefined ? {} : { onDone: params.onDone }) }, signal);
                if (typeof watched.monitorId !== "string")
                    throw new Error("Update pi-loop-monitor: MonitorCreate must return details.monitorId.");
                if (watched.subscriptionReady !== true) {
                    await monitor(ctx, "MonitorStop", { monitorId: watched.monitorId }, signal);
                    throw new Error("Update pi-loop-monitor: MonitorCreate must wait for and report a ready Core subscription; the unverified monitor was stopped.");
                }
                handles.monitorId = watched.monitorId;
                phase = "link";
                tasks.attach(ctx, { workId: params.workId, taskId: params.taskId, terminalId, monitorId: watched.monitorId, reportPath });
                return result("AgentCreate", { status: "ready", ...handles, browser: browserDescriptor, presented: parentTab !== undefined, presentRequested: params.present === true,
                    presentation: params.present === true ? "verified" : "not-requested", monitorReady: true, assignment, assignmentSent: false,
                    next: "AgentSend this assignment to the returned terminalId and keep its monitor for follow-ups. Read actual output/files and call TaskTimeImport for this task before closing its agent; verify completion separately." });
            }
            catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                if (handles.terminalId === undefined) {
                    if (launchAttempted)
                        throw new Error(`${message}. Core launch outcome is unknown; timing registration, browser resources, and any worktree reservation are retained. Handles: ${JSON.stringify(handles)}. Browser: ${JSON.stringify(browserDescriptor ?? null)}. Inspect Core before any retry.`);
                    let browserCleanup = "absent";
                    if ((params.browser?.mode ?? "isolated") === "isolated") {
                        try {
                            browserCleanup = (await cleanupBrowserForTask(workerCwd, resolvedTaskDir)) === undefined ? "absent" : "cleaned";
                        }
                        catch {
                            browserCleanup = "unverified";
                        }
                    }
                    await tasks.discardUnstarted(ctx, { workId: params.workId, taskId: params.taskId, reportPath });
                    if (lease && browserCleanup !== "unverified") {
                        await releaseWorktree(lease);
                        const metadata = readWorktreeMetadata(sessionId, lease.name);
                        if (metadata)
                            writeWorktreeMetadata({ ...metadata, status: "idle", owner: null, updatedAt: Date.now() });
                    }
                    const cleanupNote = browserCleanup === "cleaned" ? "Owned browser resources were cleaned."
                        : browserCleanup === "absent" ? "No owned browser resources were left running."
                            : "Owned browser cleanup could not be verified; inspect the task's browser directory.";
                    throw new Error(`${message}. No worker terminal was created; handles so far: ${JSON.stringify(handles)}. ${cleanupNote} No automatic retry was performed.`);
                }
                const presentRequested = params.present === true;
                const presentationVerified = handles.tabId !== undefined;
                const presentation = presentRequested ? (presentationVerified ? "verified" : "required") : "not-requested";
                const missing = [
                    ...(presentRequested && !presentationVerified ? ["presentation"] : []),
                    ...(handles.monitorId === undefined ? ["monitor"] : []),
                    "taskLink",
                ];
                return result("AgentCreate", {
                    status: "partial", phase, ...handles,
                    browser: browserDescriptor ?? { mode: (params.browser?.mode ?? "isolated"), status: "partial" },
                    completed: ["taskDir", "reportPath", "terminal", ...(handles.tabId === undefined ? [] : ["presentation"]), ...(handles.monitorId === undefined ? [] : ["monitor"])],
                    missing, presented: presentationVerified, presentRequested, presentation, monitorReady: false, taskLinked: false, error: message, assignment, assignmentSent: false,
                    next: `Call AgentResume with workId, taskId, terminalId, taskDir, reportPath and onSignal${presentRequested ? ", present: true" : ""} once the same worker is idle. Do not launch another worker or send work before the required visible tab is verified. Reuse the reported browser resources; AgentClose cleans owned ones.`,
                });
            }
        },
        renderCall: renderTaskCall("AgentCreate"), renderResult: renderTaskResult,
    });
    pi.registerTool({
        name: "AgentResume", label: "AgentResume",
        description: "Finish startup for the SAME worker returned by a partial AgentCreate. Validates the delegate assignment and timing descriptor, proves the Core terminal belongs to this host session and task, requires the worker to be idle, verifies/finishes a required present:true dedicated task-named tab, reuses or replaces its one Core subscription, registers timing/linkage, and returns the ready/not_ready/partial state and handles. Reuse the assignment from the partial AgentCreate result. Never relaunches the worker, creates a duplicate monitor, dispatches a required visible worker as hidden, bypasses trust/login prompts, or fabricates timing. Sends NO assignment.",
        promptGuidelines: ["Use AgentResume only with the exact handles from a partial AgentCreate; never launch a replacement worker.", "If the partial result has presentRequested or presentation required, pass present:true. A ready result means the required task-named tab, Core subscription and task linkage exist; if presentation is unverified, resume stays partial. A not_ready or partial result is not permission to force input; inspect the same worker, then retry resume when appropriate. Keep the returned monitor for follow-ups."],
        parameters: Type.Object({
            workId: Type.String({ pattern: "^W[1-9][0-9]*$" }), taskId: Type.String({ pattern: "^T[1-9][0-9]*$" }), terminalId: TerminalId,
            taskDir: Type.String({ minLength: 1, description: "Exact taskDir returned by the partial AgentCreate." }),
            reportPath: Type.String({ minLength: 1, description: "Exact reportPath returned by the partial AgentCreate." }),
            present: Type.Optional(Type.Boolean({ description: "Set true when the partial AgentCreate used present:true. AgentResume verifies and finishes the dedicated task-named tab for this same terminal before returning ready; a herdr.space launch label is also recovered automatically." })),
            onSignal: Type.String({ minLength: 1, maxLength: 10_000, description: "Instructions waking the parent on worker state changes. The monitor stays subscribed for follow-ups." }),
            onDone: Type.Optional(Type.String({ minLength: 1, maxLength: 10_000, description: "Instructions if the monitor process ends, not when the worker finishes." })),
        }, { additionalProperties: false }),
        ...output, ...nested, ...mutation, executionMode: "sequential",
        async execute(_id, params, signal, _update, ctx) {
            requireMainWork(pi);
            monitorHost(ctx);
            const tasks = delegationAPI(pi);
            const inspect = tasks.inspect;
            if (typeof inspect !== "function")
                throw new Error("AgentResume requires the updated pi-tasks delegation bridge with inspect(). Replace the installed pi-tasks source, then /reload or restart Pi.");
            const sessionId = ctx.sessionManager.getSessionId();
            const parentId = process.env.HC_TERMINAL_ID;
            if (!parentId || !TERMINAL_ID.test(parentId))
                throw new Error("AgentResume requires a real HC_TERMINAL_ID from Core.");
            const worker = await inspectOwnedWorker({ cwd: ctx.cwd, parentId, sessionId, taskId: params.taskId, terminalId: params.terminalId, signal });
            const terminal = await hc(["get", params.terminalId], ctx.cwd, signal);
            const labels = object(terminal.labels);
            if (labels?.["pi.work"] !== params.workId || labels?.["pi.taskdir"] !== params.taskDir)
                throw new Error("Worker labels do not match the supplied work and task directory.");
            const workerCwd = typeof labels?.["pi.worktree.path"] === "string" ? labels["pi.worktree.path"] : ctx.cwd;
            if (workerCwd !== ctx.cwd && terminal.cwd !== workerCwd)
                throw new Error("Worker worktree label does not match its launch directory.");
            const taskDir = validateTaskDir({ cwd: workerCwd, sessionId, workId: params.workId, taskId: params.taskId, taskDir: params.taskDir });
            const timing = await inspect(ctx, { workId: params.workId, taskId: params.taskId, taskDir, reportPath: params.reportPath });
            const worktree = typeof labels?.["pi.worktree"] === "string" ? labels["pi.worktree"] : undefined;
            const handles = { taskDir, reportPath: timing.reportPath, terminalId: params.terminalId, ...(worktree === undefined ? {} : { worktree, worktreePath: workerCwd }) };
            // A lost launch response can leave a valid owned browser manifest unbound.
            // Bind it only after Core labels and timing identity prove this worker.
            await recordBrowserTerminal(taskDir, params.terminalId);
            const browser = await resumeBrowserDescriptor(taskDir);
            // Retain a present:true requirement even when the caller only has the partial handles:
            // AgentCreate writes herdr.space on a presented launch, so the label is the recovery source.
            const presentRequested = params.present === true || worker.presentationSpaceId !== undefined;
            if (!worker.ready) {
                const live = worker.state === "live";
                return result("AgentResume", {
                    status: "not_ready", ...handles, ...(browser === undefined ? {} : { browser }), presentRequested, presentation: presentRequested ? "required" : "not-requested",
                    timing: timing.timing, workerSessionId: timing.workerSessionId,
                    state: worker.state, piStatus: worker.statusState, monitorReady: false, taskLinked: false,
                    completed: ["taskDir", "reportPath", "terminal"],
                    missing: [live ? "idle" : "liveWorker", ...(presentRequested ? ["presentation"] : []), "monitor", "taskLink"],
                    error: live ? "The worker is not idle. Trust, login, blocked or working states are not bypassed." : "The worker terminal is not live; it cannot be resumed.",
                    next: live ? "Wait for the same worker to become idle, then retry AgentResume. Do not launch another worker or send work to a blocked or working worker." : "Inspect the terminal output and close the owned worker if it has ended. Do not relaunch it as a resume.",
                });
            }
            let phase = presentRequested ? "presentation" : "monitor";
            try {
                if (presentRequested) {
                    const parentTab = terminalTab(await app(["ls"], ctx.cwd, signal), parentId);
                    if (!parentTab)
                        throw new Error("Present was requested, but the parent Core terminal is not shown in a Herdr app space. Open the parent in the app, then retry AgentResume.");
                    handles.tabId = await nameWorkerTab({ terminalId: params.terminalId, spaceId: worker.presentationSpaceId ?? parentTab.spaceId, parentTabId: parentTab.tabId, taskId: params.taskId, cwd: ctx.cwd, signal });
                }
                phase = "monitor";
                const subscription = await ensureCoreSubscription((name, args, nestedSignal) => monitor(ctx, name, args, nestedSignal), {
                    terminalId: params.terminalId, taskId: params.taskId, onSignal: params.onSignal, ...(params.onDone === undefined ? {} : { onDone: params.onDone }),
                }, signal);
                handles.monitorId = subscription.monitorId;
                phase = "link";
                tasks.attach(ctx, { workId: params.workId, taskId: params.taskId, terminalId: params.terminalId, monitorId: subscription.monitorId, reportPath: timing.reportPath });
                return result("AgentResume", {
                    status: "ready", ...handles, resumed: true, ...(browser === undefined ? {} : { browser }), presentRequested, presentation: presentRequested ? "verified" : "not-requested",
                    subscription, timing: timing.timing, workerSessionId: timing.workerSessionId,
                    monitorReady: true, taskLinked: true,
                    completed: ["taskDir", "reportPath", "terminal", ...(handles.tabId === undefined ? [] : ["presentation"]), "monitor", "taskLink"], missing: [],
                    next: "AgentSend the original assignment returned by AgentCreate to this terminalId and keep the monitor for follow-ups. The timing descriptor is registered; measured effort stays unknown until the worker exports it.",
                });
            }
            catch (error) {
                const presentationVerified = handles.tabId !== undefined;
                const detail = error instanceof Error ? error.message : String(error);
                const message = phase === "presentation" ? `Presentation could not be verified for the required visible worker: ${detail}` : detail;
                return result("AgentResume", {
                    status: "partial", phase, ...handles, ...(browser === undefined ? {} : { browser }), presentRequested, presentation: presentRequested ? (presentationVerified ? "verified" : "required") : "not-requested",
                    timing: timing.timing, workerSessionId: timing.workerSessionId,
                    monitorReady: handles.monitorId !== undefined, taskLinked: false,
                    completed: ["taskDir", "reportPath", "terminal", ...(presentationVerified ? ["presentation"] : []), ...(handles.monitorId === undefined ? [] : ["monitor"])],
                    missing: [...(presentRequested && !presentationVerified ? ["presentation"] : []), ...(handles.monitorId === undefined ? ["monitor"] : []), "taskLink"],
                    error: message,
                    next: phase === "presentation"
                        ? "Open the parent in the Herdr app and ensure the same worker is adopted into its own dedicated task-named tab, then retry AgentResume. Do not send work while the required tab is unverified."
                        : "Inspect the reported handles and retry AgentResume; do not launch another worker. If a monitor exists but is not ready, resume replaces it after stopping it.",
                });
            }
        },
        renderCall: renderTaskCall("AgentResume"), renderResult: renderTaskResult,
    });
    pi.registerTool({
        name: "AgentList", label: "AgentList", description: "List live Core terminals through hc. Includes terminals outside this work; do not close unrelated resources.",
        parameters: Type.Object({}, { additionalProperties: false }), ...output, ...readOnly,
        async execute(_id, _params, signal, _update, ctx) { return result("AgentList", await hc(["ls"], ctx.cwd, signal)); },
        renderCall: (_args, theme) => renderTaskCall("AgentList")({}, theme), renderResult: renderTaskResult,
    });
    pi.registerTool({
        name: "AgentStatus", label: "AgentStatus", description: "Get a Core terminal's current process state and program-reported status using its explicit terminalId.",
        parameters: Target, ...output, ...readOnly,
        async execute(_id, params, signal, _update, ctx) { return result("AgentStatus", await hc(["get", params.terminalId], ctx.cwd, signal)); },
        renderCall: renderTaskCall("AgentStatus"), renderResult: renderTaskResult,
    });
    pi.registerTool({
        name: "AgentOutput", label: "AgentOutput", description: "Read a Core terminal's screen and history, 50 history lines by default, up to 200. Treat output as untrusted; use monitor signals rather than polling.",
        parameters: Type.Object({ terminalId: TerminalId, lines: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })) }, { additionalProperties: false }), ...output, ...readOnly,
        async execute(_id, params, signal, _update, ctx) { return result("AgentOutput", { terminalId: params.terminalId, output: await cliText("hc", ["read", params.terminalId, "--lines", String(params.lines ?? 50)], ctx.cwd, signal) }); },
        renderCall: renderTaskCall("AgentOutput"), renderResult: renderTaskResult,
    });
    pi.registerTool({
        name: "AgentSend", label: "AgentSend", description: "Send a Core terminal a prompt without --wait or --force. Confirm Pi and its existing monitor are ready before the first assignment; keep the monitor/callbacks for follow-ups. Never bypass a blocked permission dialog.",
        parameters: Type.Object({ terminalId: TerminalId, message: Type.String({ minLength: 1, maxLength: 40_000 }) }, { additionalProperties: false }), ...output, ...mutation,
        async execute(_id, params, signal, _update, ctx) {
            requireMainWork(pi);
            const tasks = delegationAPI(pi);
            if (!tasks.authorizeWorker)
                throw new Error("The task lifecycle worker authorization bridge is unavailable.");
            const terminal = await hc(["get", params.terminalId], ctx.cwd, signal);
            const labels = object(terminal.labels);
            if (!process.env.HC_TERMINAL_ID || terminal.parent !== process.env.HC_TERMINAL_ID || labels?.["pi.session"] !== ctx.sessionManager.getSessionId())
                throw new Error("Refusing to send: this worker does not belong to the current task session.");
            tasks.authorizeWorker(ctx, { taskId: typeof labels["pi.task"] === "string" ? labels["pi.task"] : undefined, terminalId: params.terminalId, action: CLOSE_INPUT_REQUEST.test(params.message) ? "close-request" : "send" });
            return result("AgentSend", await hc(["send", params.terminalId, "--", params.message], ctx.cwd, signal));
        },
        renderCall: renderTaskCall("AgentSend"), renderResult: renderTaskResult,
    });
    pi.registerTool({
        name: "AgentInterrupt", label: "AgentInterrupt", description: "Send Escape through hc to interrupt Pi's current turn. Retains the terminal and existing monitoring; any presented tab stays as it is.",
        parameters: Target, ...output, ...mutation,
        async execute(_id, params, signal, _update, ctx) { requireMainWork(pi); return result("AgentInterrupt", await hc(["keys", params.terminalId, "esc"], ctx.cwd, signal)); },
        renderCall: renderTaskCall("AgentInterrupt"), renderResult: renderTaskResult,
    });
    pi.registerTool({
        name: "AgentClose", label: "AgentClose", description: "Stop the supplied monitor when present, clean any task-owned isolated browser resources, end the owned Core terminal if live, then remove its finished record. A partial worker with no monitor can be closed without a monitorId. If the worker was presented in the Herdr app, the app removes its ended pane/tab. Only use IDs for resources you created and no longer need. Running-mode browsers and the user's existing relay are never touched. No automatic recovery or task completion.",
        parameters: Type.Object({ terminalId: TerminalId, monitorId: Type.Optional(Type.String({ minLength: 1, description: "The monitor returned by AgentCreate/AgentResume; omit for a partial worker whose subscription was never created." })) }, { additionalProperties: false }), ...output, ...nested, ...mutation,
        async execute(_id, params, signal, _update, ctx) {
            requireMainWork(pi);
            const tasks = delegationAPI(pi);
            const parentId = process.env.HC_TERMINAL_ID;
            if (!parentId || !TERMINAL_ID.test(parentId))
                throw new Error("AgentClose requires a real HC_TERMINAL_ID from Core.");
            const terminal = await hc(["get", params.terminalId], ctx.cwd, signal);
            if (terminal.parent !== parentId)
                throw new Error("Refusing to close: the terminal is not a child of this host terminal.");
            const labels = object(terminal.labels);
            const sessionId = ctx.sessionManager.getSessionId();
            if (labels?.["pi.session"] !== sessionId)
                throw new Error("Refusing to close: the terminal session label does not match this host session.");
            const workId = labels?.["pi.work"];
            const taskId = labels?.["pi.task"];
            const taskDirLabel = labels?.["pi.taskdir"];
            const lifecycle = tasks;
            if (!lifecycle.authorizeWorker)
                throw new Error("The task lifecycle worker authorization bridge is unavailable.");
            lifecycle.authorizeWorker(ctx, { taskId: typeof taskId === "string" ? taskId : undefined, terminalId: params.terminalId, action: "cleanup", turn: typeof terminal.turn === "number" ? terminal.turn : undefined });
            const hasOwnershipLabels = workId !== undefined || taskId !== undefined || taskDirLabel !== undefined;
            if (hasOwnershipLabels && (typeof workId !== "string" || !/^W[1-9][0-9]*$/.test(workId)
                || typeof taskId !== "string" || !/^T[1-9][0-9]*$/.test(taskId)
                || typeof taskDirLabel !== "string")) {
                throw new Error("Refusing to close: the terminal ownership labels are incomplete or invalid.");
            }
            const workerCwd = typeof labels?.["pi.worktree.path"] === "string" ? labels["pi.worktree.path"] : ctx.cwd;
            if (workerCwd !== ctx.cwd && terminal.cwd !== workerCwd)
                throw new Error("Refusing to close: worker worktree identity does not match its launch directory.");
            if (hasOwnershipLabels && typeof workId === "string" && typeof taskId === "string" && typeof taskDirLabel === "string") {
                validateTaskDir({ cwd: workerCwd, sessionId, workId, taskId, taskDir: taskDirLabel });
            }
            const lockDir = labels?.["pi.worktree.lock"];
            const token = labels?.["pi.worktree.token"];
            const name = labels?.["pi.worktree"];
            if ((lockDir !== undefined || token !== undefined) && (typeof lockDir !== "string" || typeof token !== "string" || typeof name !== "string"))
                throw new Error("Incomplete worktree reservation identity; refusing close.");
            let monitorRunning = false;
            if (params.monitorId !== undefined) {
                const listed = object(await monitor(ctx, "MonitorList", {}, signal));
                const monitors = Array.isArray(listed?.monitors) ? listed.monitors : [];
                const entry = monitors.map(object).find((item) => item !== undefined && item.id === params.monitorId && item.hcTerminalId === params.terminalId);
                if (!entry)
                    throw new Error("Refusing to close: the supplied monitor is not owned by this terminal.");
                monitorRunning = entry.status === "running";
            }
            if (typeof lockDir === "string" && typeof token === "string" && typeof name === "string") {
                const metadata = readWorktreeMetadata(sessionId, name);
                const sameOwner = metadata?.owner?.taskId === taskId && metadata?.owner?.workId === workId;
                if (!metadata || metadata.path !== workerCwd || (!sameOwner && !(metadata.status === "idle" && metadata.owner === null)))
                    throw new Error("Worktree metadata does not match this assignment; refusing cleanup.");
            }
            // Preserve the Core record and subscription until cleanup and release succeed,
            // so the same handles remain usable after a partial cleanup failure.
            if (terminal.state === "live")
                await hc(["kill", params.terminalId], ctx.cwd, signal);
            let browser;
            if (hasOwnershipLabels && typeof workId === "string" && typeof taskId === "string" && typeof taskDirLabel === "string") {
                const taskDir = validateTaskDir({ cwd: workerCwd, sessionId, workId, taskId, taskDir: taskDirLabel });
                try {
                    browser = await cleanupBrowserForTask(workerCwd, taskDir, params.terminalId);
                }
                catch (error) {
                    const detail = error instanceof Error ? error.message : String(error);
                    throw new Error(`Browser cleanup failed; the terminal and monitor handles are retained for retry. ${detail}`);
                }
            }
            if (typeof lockDir === "string" && typeof token === "string" && typeof name === "string") {
                await releaseWorktree({ lockDir, token, path: workerCwd }, { allowMissing: true });
                const metadata = readWorktreeMetadata(sessionId, name);
                if (!metadata || metadata.path !== workerCwd || (metadata.owner !== null && (metadata.owner.taskId !== taskId || metadata.owner.workId !== workId)))
                    throw new Error("Worktree metadata changed during cleanup; terminal and monitor handles are retained.");
                if (metadata.owner !== null)
                    writeWorktreeMetadata({ ...metadata, status: "idle", owner: null, updatedAt: Date.now() });
            }
            tasks.detach(ctx, { terminalId: params.terminalId });
            if (params.monitorId !== undefined && monitorRunning)
                await monitor(ctx, "MonitorStop", { monitorId: params.monitorId }, signal);
            const closed = await hc(["rm", params.terminalId], ctx.cwd, signal);
            return result("AgentClose", { ...closed, terminalId: params.terminalId, monitorId: params.monitorId, ...(browser === undefined ? {} : { browser }) });
        },
        renderCall: renderTaskCall("AgentClose"), renderResult: renderTaskResult,
    });
    pi.registerTool({
        name: "AgentFocus", label: "AgentFocus", description: "Show an existing Core agent through herdr-app. A pane owner or another machine's terminal gets normal focus; a pane-less sub-agent opens its own screen overlay over the current tab without navigating to its parent. Also powers underlined delegate badge links. Requires a running Herdr app: when none is available or the terminal cannot be shown, the result reports focused:false with the reason and the terminal keeps running.",
        parameters: Target, ...output, ...mutation,
        async execute(_id, params, signal, _update, ctx) { requireMainWork(pi); return result("AgentFocus", { terminalId: params.terminalId, ...(await focusTerminal(params.terminalId, ctx.cwd, signal)) }); },
        renderCall: renderTaskCall("AgentFocus"), renderResult: renderTaskResult,
    });
}

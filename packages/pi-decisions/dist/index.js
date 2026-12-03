import { execFile } from "node:child_process";
import { statSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { Type } from "typebox";
import { checkAnswer, findState, loadState, stopOwnedChildren, submissionResult, submitQuestion, watcherCommand, withdrawQuestion, } from "./core.js";
import { classifyPendingPath, optionalJson } from "./model.js";
const block = Type.Union([
    Type.Object({ type: Type.Literal("text"), text: Type.String() }, { additionalProperties: false }),
    Type.Object({
        type: Type.Literal("image"),
        path: Type.String({ description: "Complete absolute filesystem path" }),
        alt: Type.String(),
        caption: Type.Optional(Type.String()),
    }, { additionalProperties: false }),
    Type.Object({
        type: Type.Literal("video"),
        path: Type.String({
            description: "Complete absolute filesystem path to MP4 or WebM",
        }),
        caption: Type.Optional(Type.String()),
    }, { additionalProperties: false }),
    Type.Object({
        type: Type.Literal("mermaid"),
        code: Type.String(),
        caption: Type.Optional(Type.String()),
    }, { additionalProperties: false }),
]);
const common = {
    questionId: Type.String(),
    question: Type.String(),
    label: Type.Optional(Type.String()),
};
// The shared core also validates mode-specific requirements for CLI callers.
const submission = Type.Object({
    ...common,
    mode: Type.Union([
        Type.Literal("single"),
        Type.Literal("multiple"),
        Type.Literal("review"),
    ]),
    content: Type.Optional(Type.Array(block)),
    options: Type.Optional(Type.Array(Type.Object({
        id: Type.String(),
        label: Type.String(),
        content: Type.Optional(Type.Array(block)),
    }, { additionalProperties: false }))),
    recommended: Type.Optional(Type.String()),
    taskIds: Type.Optional(Type.Array(Type.String(), {
        description: 'Pi task IDs this question blocks, such as ["T12","T18"]. Naming them lets a rearm or withdrawal tell the agent exactly which task records must be reconciled in the same turn. Existing links are never silently replaced.',
    })),
}, { additionalProperties: false });
function result(value, isError = false) {
    return {
        content: [{ type: "text", text: JSON.stringify(value) }],
        details: value,
        isError,
    };
}
function failure(error) {
    return result({ error: error instanceof Error ? error.message : String(error) }, true);
}
function textContent(result) {
    return result.content
        .filter((c) => c.type === "text")
        .map((c) => c.text ?? "")
        .join("\n");
}
function hasLocalDesktop() {
    if (process.platform !== "darwin" ||
        process.env.SSH_CONNECTION ||
        process.env.SSH_TTY ||
        process.env.CI ||
        process.env.TERM === "dumb")
        return false;
    try {
        return (process.getuid?.() === statSync("/dev/console").uid &&
            statSync("/dev/console").uid !== 0);
    }
    catch {
        return false;
    }
}
export default function decisions(pi) {
    const openedPages = new Set();
    const pending = new Set();
    const monitors = new Map();
    // Sequential tools keep a question's submit/wait and watcher acquisition indivisible in this runtime.
    const remember = () => pi.appendEntry("pi-decisions.pending", { statePaths: [...pending] });
    async function observe(file, ctx) {
        const previous = monitors.get(file);
        if (previous) {
            const listed = await ctx.executeTool("MonitorList", {});
            if (listed.isError)
                throw new Error("Unable to verify the existing answer watcher; inspect MonitorList");
            const line = textContent(listed.result)
                .split("\n")
                .find((line) => line.includes(`#${previous} [`));
            if (line?.includes("[running]"))
                return previous;
            monitors.delete(file);
            throw new Error("Answer watcher ended without an archived answer. Inspect MonitorList for the failure, then call WaitForAnswer again to re-arm.");
        }
        const state = await loadState(file, ctx.sessionManager.getSessionId());
        const outcome = await ctx.executeTool("MonitorCreate", {
            command: watcherCommand(file),
            description: `Wait for decision ${state.questionId}`,
            timeout: 0,
            onDone: "Decision watcher ended. Call WaitForAnswer with " +
                JSON.stringify({ questionId: state.questionId }) +
                ". The answer is valid only if archived; a watcher failure/cancellation is an error, not a user response. Inspect MonitorList if no answer exists.",
        });
        if (outcome.isError)
            throw new Error(`Unable to start the answer watcher: ${textContent(outcome.result)}`);
        const details = outcome.result.details;
        const id = typeof details?.monitorId === "string"
            ? details.monitorId
            : textContent(outcome.result).match(/Monitor #?(\S+) started:/)?.[1];
        if (!id)
            throw new Error("MonitorCreate did not return an identifiable watcher. Inspect MonitorList before retrying.");
        monitors.set(file, id);
        return id;
    }
    /**
     * Stop only this question's registered watcher. Removing the map entry first
     * prevents a later check from treating the stopped watcher as an armed one.
     * The stop failure is reported, never hidden and never replaced by an answer.
     */
    async function stopRegisteredWatcher(file, ctx) {
        const monitorId = monitors.get(file);
        monitors.delete(file);
        if (!monitorId)
            return undefined;
        try {
            const stopped = await ctx.executeTool("MonitorStop", { monitorId });
            if (stopped.isError)
                return `Watcher ${monitorId} could not be stopped: ${textContent(stopped.result)}`;
            return undefined;
        }
        catch (e) {
            return `Watcher ${monitorId} could not be stopped: ${e instanceof Error ? e.message : String(e)}`;
        }
    }
    pi.registerTool({
        name: "SubmitQuestion",
        label: "SubmitQuestion",
        description: "Present a fixed single-choice, multiple-choice or free-text review page. Supply questionId, mode (single|multiple|review), question, optional ordered content blocks, and options for choice modes. Blocks are {type:'text',text}, {type:'image',path,alt,caption?}, {type:'video',path,caption?}, or {type:'mermaid',code,caption?}; both the question and each {id,label,content?} option use the same blocks. Text blocks render Markdown (headings, lists, links, code, GFM tables); raw HTML is escaped, Markdown image syntax shows its alt text only, and link targets must be http(s) or mailto. Media paths must be complete absolute filesystem paths. Pass taskIds for every Pi task this decision blocks. No task, dir, options file, HTML or CSS is needed. Review mode omits options/recommended. Choice modes need nonempty unique-ID options. Delivery is routed internally using pi-decisions.backend configuration (default local), not a tool argument. Hosted delivery is public; only submit content approved for public sharing. Share the returned URL, then call WaitForAnswer({questionId}) once. If the question becomes unnecessary before it is answered, call WithdrawQuestion with the reason and update every linked task in the same turn; withdrawal is not an answer. Reuse requires identical immutable content and session identity.",
        parameters: submission,
        executionMode: "sequential",
        async execute(_id, params, signal, _update, ctx) {
            try {
                const config = pi.getSettings()["pi-decisions"];
                const backend = config?.backend ?? "local";
                if (config?.autoOpen !== undefined &&
                    typeof config.autoOpen !== "boolean")
                    throw new Error("pi-decisions.autoOpen must be a boolean");
                if (backend !== "here.now" && backend !== "local")
                    throw new Error("pi-decisions.backend must be here.now or local");
                const { taskIds, ...request } = params;
                const state = await submitQuestion(request, {
                    sessionId: ctx.sessionManager.getSessionId(),
                    cwd: ctx.cwd,
                    backend: backend,
                }, signal, taskIds);
                pending.add(state.statePath);
                remember();
                let opened = state.backend === "local" && openedPages.has(state.url ?? "");
                let openError;
                const automatic = hasLocalDesktop();
                if (state.backend === "local" &&
                    !openedPages.has(state.url ?? "") &&
                    (config?.autoOpen ?? automatic)) {
                    try {
                        if (!state.url ||
                            !/^http:\/\/127\.0\.0\.1:[1-9]\d*\/$/.test(state.url))
                            throw new Error("Invalid local decision URL");
                        if (process.platform !== "darwin")
                            throw new Error("Automatic opening is unsupported on this platform");
                        const url = state.url;
                        await new Promise((resolve, reject) => {
                            execFile("open", [url], (error) => error ? reject(error) : resolve());
                        });
                        openedPages.add(state.url);
                        opened = true;
                    }
                    catch (error) {
                        openError = error instanceof Error ? error.message : String(error);
                    }
                }
                return result({
                    ...submissionResult(state),
                    opened,
                    ...(openError ? { openError } : {}),
                });
            }
            catch (e) {
                return failure(e);
            }
        },
    });
    pi.registerTool({
        name: "WaitForAnswer",
        label: "WaitForAnswer",
        description: "Check a decision in this session immediately. Supply only questionId. If unanswered, arm/reuse one pi-loop-monitor watcher and return waiting; yield rather than repeatedly calling. Watcher archives a validated answer before waking this session. A withdrawn question returns a terminal withdrawn outcome and stops only its own registered watcher. Stopped/reloaded machines do not wake automatically.",
        parameters: Type.Object({ questionId: Type.String() }, { additionalProperties: false }),
        executionMode: "sequential",
        async execute(_id, params, signal, _update, ctx) {
            try {
                const state = await findState(params.questionId, ctx.cwd, ctx.sessionManager.getSessionId());
                if (state.withdrawn) {
                    const watcherStopError = await stopRegisteredWatcher(state.statePath, ctx);
                    pending.delete(state.statePath);
                    remember();
                    return result({
                        status: "withdrawn",
                        questionId: state.questionId,
                        reason: state.withdrawn.reason,
                        ...(state.taskIds === undefined ? {} : { taskIds: state.taskIds }),
                        ...(watcherStopError === undefined ? {} : { watcherStopError }),
                        instruction: "This page is retired and will not be awaited. Update every linked task record in the same turn; never treat withdrawal as a no answer.",
                    });
                }
                const checked = await checkAnswer(state.statePath, signal);
                if (checked.status === "withdrawn") {
                    const watcherStopError = await stopRegisteredWatcher(state.statePath, ctx);
                    pending.delete(state.statePath);
                    remember();
                    return result({
                        status: "withdrawn",
                        questionId: state.questionId,
                        reason: checked.reason,
                        ...(state.taskIds === undefined ? {} : { taskIds: state.taskIds }),
                        ...(watcherStopError === undefined ? {} : { watcherStopError }),
                    });
                }
                if (checked.status === "answered") {
                    pending.delete(state.statePath);
                    monitors.delete(state.statePath);
                    remember();
                    return result({ ...checked, responsePath: state.responsePath });
                }
                pending.add(state.statePath);
                remember();
                const monitorId = await observe(state.statePath, ctx);
                return result({
                    status: "waiting",
                    questionId: state.questionId,
                    url: state.url,
                    statePath: state.statePath,
                    responsePath: state.responsePath,
                    monitorId,
                    instruction: "Yield until the watcher completion wake; do not poll with model turns.",
                });
            }
            catch (e) {
                return failure(e);
            }
        },
    });
    pi.registerTool({
        name: "WithdrawQuestion",
        label: "WithdrawQuestion",
        description: "Retire an unanswered decision page with a required reason so it stops being awaited and re-announced. This is not an answer and never changes a task: in the same turn, reconcile every linked task record (return it to active, complete it with evidence, or take it through the human cancellation decision). An armed watcher for this question is stopped and dismissed without claiming an answer; the CLI watcher exits on withdrawal. A hosted page cannot be unpublished; it is simply no longer awaited. An already answered question cannot be withdrawn.",
        parameters: Type.Object({
            questionId: Type.String(),
            reason: Type.String({ minLength: 1 }),
        }, { additionalProperties: false }),
        executionMode: "sequential",
        async execute(_id, params, _signal, _update, ctx) {
            try {
                const state = await findState(params.questionId, ctx.cwd, ctx.sessionManager.getSessionId());
                const withdrawn = await withdrawQuestion(state.statePath, params.reason);
                const watcherStopError = await stopRegisteredWatcher(withdrawn.statePath, ctx);
                pending.delete(withdrawn.statePath);
                remember();
                return result({
                    status: "withdrawn",
                    questionId: withdrawn.questionId,
                    reason: withdrawn.withdrawn?.reason,
                    ...(withdrawn.taskIds === undefined
                        ? {}
                        : { taskIds: withdrawn.taskIds }),
                    ...(watcherStopError === undefined ? {} : { watcherStopError }),
                    note: withdrawn.backend === "here.now"
                        ? "Hosted page cannot be unpublished; it will no longer be awaited or re-announced. Reconcile its linked tasks now."
                        : "Local delivery was stopped. Reconcile its linked tasks now.",
                });
            }
            catch (e) {
                return failure(e);
            }
        },
    });
    pi.on("session_start", async (_event, ctx) => {
        pending.clear();
        monitors.clear();
        for (const entry of ctx.sessionManager.getBranch())
            if (entry.type === "custom" &&
                entry.customType === "pi-decisions.pending") {
                const paths = entry.data?.statePaths;
                if (Array.isArray(paths)) {
                    pending.clear();
                    for (const file of paths)
                        if (typeof file === "string")
                            pending.add(file);
                }
            }
        const sessionId = ctx.sessionManager.getSessionId();
        // One real project root for this session start; saved references must be canonical
        // under exactly this root, not merely shaped like a state path somewhere.
        const root = await realpath(ctx.cwd);
        const rearm = [];
        const unresolved = [];
        let unattributed = 0;
        let changed = false;
        for (const file of [...pending]) {
            const saved = classifyPendingPath(root, sessionId, file);
            if (saved.kind === "unattributed") {
                pending.delete(file);
                unattributed += 1;
                changed = true;
                continue;
            }
            const statePath = saved.kind === "active" ? saved.statePath : saved.relocated;
            try {
                const state = await loadState(statePath, sessionId);
                // Bind the loaded state to this project and to the exact path requested.
                if (state.cwd !== root || state.statePath !== statePath)
                    throw new Error("Pending reference does not belong to this project");
                if (saved.kind === "legacy") {
                    pending.delete(file);
                    pending.add(state.statePath);
                    changed = true;
                }
                if (state.withdrawn) {
                    pending.delete(state.statePath);
                    changed = true;
                    continue;
                }
                if (await optionalJson(state.responsePath))
                    rearm.push({
                        questionId: state.questionId,
                        status: "answer archived",
                        ...(state.taskIds === undefined ? {} : { taskIds: state.taskIds }),
                    });
                else
                    rearm.push({
                        questionId: state.questionId,
                        status: "needs watcher re-arm; local delivery may need identical SubmitQuestion first",
                        ...(state.taskIds === undefined ? {} : { taskIds: state.taskIds }),
                    });
            }
            catch {
                // A supported reference is kept, never replaced by a fresh question identity.
                unresolved.push({
                    questionId: saved.questionId,
                    status: saved.kind === "legacy"
                        ? `stored under .pi/decisions at ${saved.statePath}; relocate it with the pi-decisions CLI migrate command, then call WaitForAnswer again`
                        : `saved at ${saved.statePath} but could not be reopened; inspect it or resubmit it with a new questionId`,
                });
            }
        }
        if (changed)
            remember();
        if (rearm.length || unresolved.length || unattributed)
            pi.sendMessage({
                customType: "pi-decisions.rearm",
                content: "Pending browser decisions were reopened. Classic monitors stop on reload/switch/shutdown. Call WaitForAnswer once for each to consume/re-arm: " +
                    JSON.stringify(rearm) +
                    " Every entry that names taskIds is a live task dependency: when the answer is consumed, or if the page is superseded, update each linked task record in the same turn. Withdraw a page you no longer need with WithdrawQuestion and the reason; withdrawal is not an answer." +
                    (unresolved.length
                        ? ` Kept, not deleted: ${JSON.stringify(unresolved)}`
                        : "") +
                    (unattributed
                        ? ` ${unattributed} saved references did not belong to this project and session; existing files were left unchanged.`
                        : ""),
                display: true,
            }, { triggerTurn: true, deliverAs: "followUp" });
    });
    pi.on("session_shutdown", async () => {
        // pi-loop-monitor owns stopping its classic monitors; lifecycle context intentionally has no executeTool.
        await stopOwnedChildren();
        pending.clear();
        monitors.clear();
    });
}

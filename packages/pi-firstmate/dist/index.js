/**
 * First Mate - configurable coordinator mode for primary Pi sessions.
 *
 * The mode keeps conversation, decisions and quick inspection in the main
 * session, and delegates project execution to workers through an available
 * installed orchestration backend. The behavioral policy lives in
 * `skills/firstmate/SKILL.md`; this extension only owns configuration, the
 * session toggle, worker suppression, status and per-run prompt guidance.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readConfiguredDefault } from "./config.js";
import { clearBannerState, ensureHerdrBanner, herdrAppHome, writeBannerState } from "./herdr-banner.js";
import { applySkillAllowlist } from "./skill-allowlist.js";
import { COORDINATOR_TOOLS_DESCRIPTION, createToolGate } from "./tool-gate.js";
import { classifyCoreWorker } from "./worker.js";
const COMMAND_NAME = "firstmate";
const CLOSE_COMMAND_NAME = "close";
const ENTRY_TYPE = "pi-firstmate.mode";
const TOOL_ENTRY_TYPE = "pi-firstmate.tools";
const SECTION_KEY = "first_mate";
const STATUS_KEY = "firstmate";
const ASK_GUARD_RELEASED_EVENT = "pi-ask:guard:released";
const ASK_GUARD_PROBE_EVENT = "pi-ask:guard:probe";
const MODE_PROBE_EVENT = "pi-firstmate:mode:probe";
const MODE_CHANGED_EVENT = "pi-firstmate:mode:changed";
const SCHEDULER_TOOLS_CHANGED_EVENT = "pi-schedulers:tools:changed";
const POLICY_DISPLAY_PATH = "skills/firstmate/SKILL.md";
const POLICY_URL = new URL("../skills/firstmate/SKILL.md", import.meta.url);
const CLOSE_SKILL_DISPLAY_PATH = "skills/close/SKILL.md";
const CLOSE_SKILL_URL = new URL("../skills/close/SKILL.md", import.meta.url);
const BANNER_ASSETS = new URL("../herdr/firstmate-banner/", import.meta.url);
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const SKILL_REMINDER = "Read the installed First Mate skill before acting.";
const ON_GUIDELINE = `First Mate coordinator mode is active for this session. ${SKILL_REMINDER} Follow the <first_mate> section: keep conversation, decisions, quick inspection and coordination local, and delegate project execution to workers through an available, authorized orchestration backend following its actual instructions. If delegation is unavailable, report the blocker instead of silently doing substantial work locally.`;
const OFF_GUIDELINE = "First Mate coordinator mode is off. Supersede any earlier First Mate coordinator guidance in this session and resume ordinary project and host instructions for project work.";
const USAGE = "Usage: /firstmate on | off | default | status. With no argument, shows status.";
const CLOSE_USAGE = "Usage: /close. Records the worker close retrospective; the coordinator verifies the record and closes the terminal.";
const CLOSE_COORDINATOR_NOTE = "/close records a worker close retrospective, so it does not start one for a coordinator session. Once a worker's result is verified and it needs no follow-up, send this command to that live worker with AgentSend, wait for its record and final report, then close its terminal.";
// A coordinator sends the command through the backend's send tool, which wraps
// the text in an `hc` envelope. Pi dispatches a slash command only when the
// submitted text starts with `/`, so the wrapped request is recognized here.
const CLOSE_INPUT_REQUEST = /^(?:\s*<hc\b[^>]*>)?\s*\/close\s*(?:<\/hc>)?\s*$/i;
function stripFrontmatter(markdown) {
    const match = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(markdown);
    return match ? markdown.slice(match[0].length) : markdown;
}
function report(ctx, message, level = "info") {
    if (ctx.hasUI) {
        ctx.ui.notify(message, level);
        return;
    }
    // Non-interactive modes have no dialog UI. Use stderr so print/json output
    // on stdout is never corrupted by extension diagnostics.
    console.error(message);
}
function errorText(error) {
    const line = (error instanceof Error ? error.message : String(error)).split("\n", 1)[0]?.trim();
    return line === undefined || line === "" ? "unknown error" : line;
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
/** Read a persisted tool-name list; `null` is an explicit cleared marker. */
function readToolNames(value) {
    if (value === null)
        return null;
    if (!Array.isArray(value))
        return undefined;
    const names = [];
    for (const item of value) {
        if (typeof item !== "string")
            return undefined;
        if (!names.includes(item))
            names.push(item);
    }
    return names;
}
function toolSetKey(tools) {
    return tools === null ? null : JSON.stringify([...tools].sort());
}
export default function firstMateExtension(pi) {
    pi.registerFlag("firstmate-worker", {
        type: "boolean",
        default: false,
        description: "Mark this Pi process as a worker; always suppress First Mate coordinator guidance",
    });
    let config = { kind: "valid", enabled: false, banner: true };
    let override = null;
    let banner;
    let guidanceEvidence = false;
    let worker;
    let policyText;
    let policyError;
    let closeWorkflow;
    let closeWorkflowError;
    const toolGate = createToolGate(pi);
    let savedActiveTools = null;
    let savedBaselineKey = null;
    let offRequestPrepared = false;
    let coordinatorCodemodePending = false;
    let skillWarningKey = null;
    // Cached for the synchronous Ask release hook, which receives no context.
    let sessionCtx;
    let schedulerMode = false;
    let modeGeneration = 0;
    let publishedGeneration = -1;
    // This synchronous query mirrors the existing effective-mode authority,
    // including its explicit-on handling and verified-worker suppression.
    function coordinatorMode() {
        const mode = resolveMode();
        const effective = sessionCtx !== undefined && mode.effective;
        if (effective !== schedulerMode) {
            schedulerMode = effective;
            modeGeneration += 1;
        }
        return { effective, generation: modeGeneration };
    }
    function publishCoordinatorMode() {
        const mode = coordinatorMode();
        if (publishedGeneration === mode.generation)
            return;
        publishedGeneration = mode.generation;
        pi.events.emit(MODE_CHANGED_EVENT, undefined);
    }
    pi.events.on(MODE_PROBE_EVENT, (request) => {
        if (!isRecord(request))
            return;
        Object.assign(request, { available: true, protocolVersion: 1, ...coordinatorMode() });
    });
    function refreshConfig() {
        const settings = pi.getSettings();
        const previous = config.kind === "valid" ? JSON.stringify(config.coordinatorSkills ?? null) : "invalid";
        config = readConfiguredDefault(settings);
        const current = config.kind === "valid" ? JSON.stringify(config.coordinatorSkills ?? null) : "invalid";
        if (previous !== current)
            skillWarningKey = null;
    }
    function coordinatorSkillNames() {
        return config.kind === "valid" ? config.coordinatorSkills : undefined;
    }
    /**
     * Narrow this run's model-facing skill advertisement. Pi rebuilds a fresh
     * normalized option list from its resource loader before every run, so the
     * filter never carries into an off, worker or default run. Skill discovery,
     * project-trust precedence and `/skill:<name>` resolution stay Pi's.
     */
    function applyCoordinatorSkills(options, ctx) {
        const names = coordinatorSkillNames();
        if (names === undefined)
            return;
        const filtered = applySkillAllowlist(options.skills, names);
        options.skills = filtered.skills;
        if (filtered.unknown.length === 0)
            return;
        const key = JSON.stringify(filtered.unknown);
        if (key === skillWarningKey)
            return;
        skillWarningKey = key;
        report(ctx, `First Mate "pi-firstmate.coordinatorSkills" names skills that are not discovered: ${filtered.unknown.join(", ")}. They are not advertised; coordinator mode and the other advertised skills are unaffected.`, "warning");
    }
    function refreshSessionState(ctx) {
        const sessionId = ctx.sessionManager.getSessionId();
        let restored = null;
        let restoredTools = null;
        let sawGuidanceSection = false;
        // Session-level state: scan every entry, not only the active branch, so
        // tree navigation inside one session does not silently undo the toggle.
        for (const entry of ctx.sessionManager.getEntries()) {
            if (entry.type === "message" && entry.message.role === "system") {
                const sections = entry.message.sections;
                const value = sections?.[SECTION_KEY];
                if (value !== undefined && value !== null)
                    sawGuidanceSection = true;
            }
            if (entry.type !== "custom")
                continue;
            if (entry.customType === TOOL_ENTRY_TYPE) {
                if (!isRecord(entry.data) || entry.data.sessionId !== sessionId)
                    continue;
                const tools = readToolNames(entry.data.tools);
                if (tools !== undefined)
                    restoredTools = tools;
                continue;
            }
            if (entry.customType !== ENTRY_TYPE)
                continue;
            if (!isRecord(entry.data))
                continue;
            const data = entry.data;
            if (data.sessionId !== sessionId)
                continue;
            if (data.enabled !== true && data.enabled !== false && data.enabled !== null)
                continue;
            restored = data.enabled;
        }
        override = restored;
        const coordinatorOnly = toolGate.coordinatorOnlyNames();
        savedActiveTools = restoredTools?.filter((name) => !coordinatorOnly.has(name)) ?? null;
        savedBaselineKey = toolSetKey(restoredTools);
        // A persisted First Mate prompt section is direct evidence that earlier
        // coordinator guidance exists in this session, including after reload.
        guidanceEvidence = sawGuidanceSection;
    }
    function loadPolicy() {
        if (policyText !== undefined)
            return policyText;
        try {
            const text = stripFrontmatter(readFileSync(fileURLToPath(POLICY_URL), "utf8")).trim();
            if (text === "")
                throw new Error("the skill file is empty");
            policyText = text;
            policyError = undefined;
            return policyText;
        }
        catch (error) {
            policyError = error instanceof Error ? error.message : String(error);
            return undefined;
        }
    }
    function loadCloseWorkflow() {
        if (closeWorkflow !== undefined)
            return closeWorkflow;
        try {
            const text = stripFrontmatter(readFileSync(fileURLToPath(CLOSE_SKILL_URL), "utf8")).trim();
            if (text === "")
                throw new Error("the skill file is empty");
            closeWorkflow = text;
            closeWorkflowError = undefined;
            return closeWorkflow;
        }
        catch (error) {
            closeWorkflowError = error instanceof Error ? error.message : String(error);
            return undefined;
        }
    }
    function closeRunText(ctx, mode) {
        const workflow = loadCloseWorkflow();
        if (workflow === undefined) {
            return {
                error: `The close workflow could not be read from ${CLOSE_SKILL_DISPLAY_PATH}: ${closeWorkflowError}. Nothing was recorded and no run was started.`,
            };
        }
        const sessionId = ctx.sessionManager.getSessionId();
        const role = mode.worker.kind === "worker"
            ? `verified Core worker for parent task ${mode.worker.task} in parent session ${mode.worker.parentSessionId}; the coordinator still verifies the result and closes this terminal`
            : mode.worker.kind === "explicit-worker"
                ? "explicit worker process; the coordinator still verifies the result and closes this terminal"
                : "ordinary session";
        return {
            text: `Run the close retrospective now. Session ${sessionId}; ${role}; repository working directory ${ctx.cwd}.\n\n${workflow}`,
        };
    }
    function resolveMode() {
        const configuredDefault = config.kind === "valid" ? config.enabled : false;
        const requested = override !== null ? override : configuredDefault;
        const classification = worker ?? {
            kind: "unknown",
            terminalId: "",
            message: "the Core worker check has not completed",
        };
        let effective = requested;
        let uncertain = false;
        if (classification.kind === "worker" || classification.kind === "explicit-worker") {
            effective = false;
        }
        else if (classification.kind === "unknown" && override === null && requested) {
            // Never apply the configured default to a possible worker.
            effective = false;
            uncertain = true;
        }
        return {
            effective,
            worker: classification,
            suppressed: (classification.kind === "worker" || classification.kind === "explicit-worker") && requested,
            uncertain,
        };
    }
    /**
     * Restrict the model-facing tools while coordinator mode is effective, and
     * restore the activation state from before the first restriction when it turns
     * off. The baseline is persisted in existing session state so a resumed process
     * can restore the exact pre-gate set before a model request records it again.
     */
    function saveToolBaseline(ctx, tools) {
        const key = toolSetKey(tools);
        if (key === savedBaselineKey)
            return;
        if (tools === null && savedBaselineKey === null)
            return;
        pi.appendEntry(TOOL_ENTRY_TYPE, { sessionId: ctx.sessionManager.getSessionId(), tools });
        savedBaselineKey = key;
    }
    function clearRestoredToolBaseline(ctx) {
        if (resolveMode().effective || savedActiveTools === null)
            return;
        const active = new Set(pi.getActiveTools());
        if (!savedActiveTools.every((name) => active.has(name)))
            return;
        savedActiveTools = null;
        saveToolBaseline(ctx, null);
    }
    /**
     * Ask (pi-research) answers this probe on Pi's shared event bus. While it
     * reports an active read-only guard, restoring First Mate's saved tools would
     * widen a restriction another extension is enforcing.
     */
    function askGuardActive() {
        const request = {};
        pi.events.emit(ASK_GUARD_PROBE_EVENT, request);
        return request.available === true && request.protocolVersion === 1 && request.active === true;
    }
    function syncToolGate(ctx) {
        publishCoordinatorMode();
        const coordinatorOnly = toolGate.coordinatorOnlyNames();
        const ordinaryTools = (tools) => tools.filter((name) => !coordinatorOnly.has(name));
        if (savedActiveTools !== null)
            savedActiveTools = ordinaryTools(savedActiveTools);
        if (!coordinatorMode().effective || askGuardActive()) {
            const active = pi.getActiveTools();
            const kept = ordinaryTools(active);
            if (kept.length !== active.length)
                pi.setActiveTools(kept);
        }
        if (resolveMode().effective) {
            offRequestPrepared = false;
            const active = pi.getActiveTools();
            // Record everything that is actually active before hiding it. This
            // includes direct tools registered and auto-activated during the run,
            // without adding tools that were never active.
            // Codemode activated solely for coordinator use must not enter the saved baseline.
            const baselineActive = savedActiveTools !== null && !savedActiveTools.includes("codemode")
                ? active.filter((name) => name !== "codemode") : active;
            savedActiveTools = ordinaryTools(savedActiveTools === null ? baselineActive : [...new Set([...savedActiveTools, ...baselineActive])]);
            saveToolBaseline(ctx, savedActiveTools);
            toolGate.hide();
            // Never widen ASK's read-only set. Only the owning scheduler can make
            // its registration declarable; do not guess a foreign tool name.
            if (coordinatorMode().effective && !askGuardActive()) {
                const available = pi.getAllTools().filter((tool) => coordinatorOnly.has(tool.name) && tool.exposure === "model-only");
                const current = pi.getActiveTools();
                const missing = available.filter((tool) => !current.includes(tool.name)).map((tool) => tool.name);
                if (!current.includes("codemode") && pi.getAllTools().some((tool) => tool.name === "codemode")) {
                    missing.push("codemode");
                    if (!savedActiveTools.includes("codemode"))
                        coordinatorCodemodePending = true;
                }
                if (missing.length > 0)
                    pi.setActiveTools([...current, ...missing]);
            }
            return;
        }
        if (savedActiveTools === null)
            return;
        // Another extension's read-only guard is enforcing its own tool set.
        // Restoring here would widen it; the released hook below runs this gate
        // again after that guard restores its captured list.
        if (askGuardActive())
            return;
        const active = pi.getActiveTools().filter((name) => name !== "codemode" || !coordinatorCodemodePending);
        coordinatorCodemodePending = false;
        const activeSet = new Set(active);
        if (savedActiveTools.some((name) => !activeSet.has(name)) || active.length !== pi.getActiveTools().length) {
            pi.setActiveTools([...new Set([...savedActiveTools, ...active])]);
        }
    }
    async function classifyWorker() {
        // An explicit process marker must not depend on hc being installed or live.
        if (pi.getFlag("firstmate-worker") === true)
            return { kind: "explicit-worker" };
        return classifyCoreWorker(pi);
    }
    async function ensureWorkerKnown() {
        if (worker !== undefined && worker.kind !== "unknown")
            return;
        worker = await classifyWorker();
    }
    function saveOverride(enabled, ctx) {
        const sessionId = ctx.sessionManager.getSessionId();
        pi.appendEntry(ENTRY_TYPE, { sessionId, enabled });
        override = enabled;
    }
    function syncIndicator(ctx) {
        ctx.ui.setStatus(STATUS_KEY, resolveMode().effective ? "First Mate · read skill" : undefined);
    }
    /**
     * Publish the effective mode that the optional Herdr banner reads, and make
     * the mod/layout ready in a verified primary Core session. Workers, non-Core
     * sessions and an inconclusive Core check clear their own state instead of
     * advertising coordinator mode. Banner problems never affect First Mate.
     */
    function syncBanner(ctx) {
        const sessionId = ctx.sessionManager.getSessionId();
        const mode = resolveMode();
        const clearOwnState = () => {
            const terminal = "terminalId" in mode.worker ? mode.worker.terminalId : process.env.HC_TERMINAL_ID?.trim();
            try {
                clearBannerState(herdrAppHome(), sessionId, terminal);
            }
            catch {
                // Banner cleanup must never disturb mode.
            }
        };
        if (config.kind === "invalid") {
            clearOwnState();
            banner = { kind: "off", detail: "settings are invalid" };
            return;
        }
        if (config.bannerProblem !== undefined) {
            clearOwnState();
            banner = { kind: "off", detail: `invalid setting: ${config.bannerProblem}` };
            return;
        }
        if (!config.banner) {
            clearOwnState();
            banner = { kind: "off", detail: 'disabled by "pi-firstmate.banner"' };
            return;
        }
        if (!SESSION_ID.test(sessionId)) {
            banner = { kind: "unavailable", detail: "the Pi session ID cannot identify a state file" };
            return;
        }
        switch (mode.worker.kind) {
            case "explicit-worker":
            case "worker":
                clearOwnState();
                banner = { kind: "off", detail: "worker sessions never show it" };
                return;
            case "not-core":
                clearOwnState();
                banner = { kind: "off", detail: "this Pi process is not in a Herdr Core terminal" };
                return;
            case "unknown":
                clearOwnState();
                banner = { kind: "off", detail: `the Core worker check failed (${mode.worker.message})` };
                return;
            case "primary": {
                const appHome = herdrAppHome();
                const setup = ensureHerdrBanner(appHome, BANNER_ASSETS);
                try {
                    writeBannerState(appHome, {
                        sessionId,
                        terminal: mode.worker.terminalId,
                        effective: mode.effective,
                    });
                }
                catch (error) {
                    banner = { kind: "unavailable", detail: `the session state could not be written: ${errorText(error)}` };
                    return;
                }
                banner =
                    setup.state === "unavailable"
                        ? { kind: "unavailable", detail: setup.detail }
                        : {
                            kind: "ready",
                            detail: `${setup.detail}, ${mode.effective ? "shown in this session's tab" : "collapsed while this session is off"}`,
                        };
                return;
            }
        }
    }
    function bannerText() {
        if (banner === undefined)
            return "not checked yet";
        return banner.kind === "ready" ? banner.detail : `${banner.kind}: ${banner.detail}`;
    }
    function configuredDefaultText() {
        if (config.kind === "invalid")
            return `off (invalid settings: ${config.message})`;
        return config.enabled
            ? `on (settings "pi-firstmate.enabled")`
            : `off (settings "pi-firstmate.enabled" or omitted)`;
    }
    function workerText(classification) {
        switch (classification.kind) {
            case "explicit-worker":
                return "explicit worker (--firstmate-worker); coordinator guidance is never applied in workers";
            case "not-core":
                return "not a Core process";
            case "primary":
                return `primary Core session (${classification.terminalId})`;
            case "worker": {
                const parent = classification.parent ? `, parent=${classification.parent}` : "";
                return `verified Core worker pi.task=${classification.task}, pi.session=${classification.parentSessionId}${parent}; coordinator guidance is never applied in workers`;
            }
            case "unknown":
                return `unknown: ${classification.message}`;
        }
    }
    function skillsText(ctx) {
        const names = coordinatorSkillNames();
        if (config.kind === "invalid")
            return "all discovered skills advertised (settings are invalid)";
        if (config.kind === "valid" && config.coordinatorSkillsProblem !== undefined) {
            return `all discovered skills advertised (invalid setting: ${config.coordinatorSkillsProblem})`;
        }
        if (!resolveMode().effective)
            return "all discovered skills advertised (coordinator mode is off)";
        if (names === undefined)
            return "all discovered skills advertised (no filter configured)";
        const discovered = ctx.getSystemPromptOptions().skills ?? [];
        // Pi never advertises a skill with `disable-model-invocation`, so count that
        // rule too instead of reporting a skill as advertised when it cannot be.
        const advertisable = discovered.filter((skill) => !skill.disableModelInvocation);
        const filtered = applySkillAllowlist(advertisable, names);
        const unknown = applySkillAllowlist(discovered, names).unknown;
        const count = discovered.length === 0
            ? "no skills are discovered"
            : advertisable.length === 0
                ? "no discovered skills can be advertised"
                : filtered.skills.length === 0
                    ? `none of ${advertisable.length} discovered skills advertised`
                    : `${filtered.skills.length} of ${advertisable.length} discovered skills advertised`;
        const unknownText = unknown.length === 0 ? "" : `; not discovered: ${unknown.join(", ")}`;
        return `${count} by "pi-firstmate.coordinatorSkills"${unknownText}`;
    }
    function statusText(ctx) {
        const mode = resolveMode();
        const state = mode.suppressed
            ? "off (worker suppression)"
            : mode.uncertain
                ? "off (worker check failed)"
                : mode.effective
                    ? "on"
                    : "off";
        const policy = loadPolicy();
        const guidance = mode.effective
            ? policy
                ? `injected from ${POLICY_DISPLAY_PATH}`
                : `not injected: ${policyError ?? "the skill policy is unavailable"}`
            : "not injected";
        const lines = [
            `First Mate: ${state}`,
            `Configured default: ${configuredDefaultText()}`,
            `Session override: ${override === null ? "none" : override ? "on" : "off"}`,
            `Worker: ${workerText(mode.worker)}`,
            `Tools: ${mode.effective ? `restricted to ${COORDINATOR_TOOLS_DESCRIPTION}` : "normal"}`,
            `Skills: ${skillsText(ctx)}`,
            `Banner: ${bannerText()}`,
            `Guidance: ${guidance}`,
        ];
        const bannerProblem = config.kind === "valid" && config.bannerProblem !== undefined;
        const skillsProblem = config.kind === "valid" && config.coordinatorSkillsProblem !== undefined;
        const level = config.kind === "invalid"
            ? "error"
            : bannerProblem || skillsProblem || mode.suppressed || mode.uncertain || (mode.effective && !policy)
                ? "warning"
                : "info";
        return { text: lines.join("\n"), level };
    }
    pi.registerCommand(COMMAND_NAME, {
        description: "Turn First Mate coordinator mode on or off, or report its status",
        getArgumentCompletions: (prefix) => {
            const trimmed = prefix.trim();
            if (trimmed.includes(" "))
                return null;
            const matches = ["on", "off", "status", "default"].filter((value) => value.startsWith(trimmed));
            return matches.length > 0 ? matches.map((value) => ({ value, label: value })) : null;
        },
        handler: async (args, ctx) => {
            refreshConfig();
            const parts = args.trim().split(/\s+/).filter(Boolean);
            const action = parts[0]?.toLowerCase();
            if (action === undefined || action === "status") {
                if (parts.length > 1) {
                    report(ctx, USAGE, "warning");
                    return;
                }
                await ensureWorkerKnown();
                syncToolGate(ctx);
                syncBanner(ctx);
                const status = statusText(ctx);
                report(ctx, status.text, status.level);
                return;
            }
            if (parts.length > 1 || (action !== "on" && action !== "off" && action !== "default")) {
                report(ctx, USAGE, "warning");
                return;
            }
            await ensureWorkerKnown();
            if (action === "on") {
                saveOverride(true, ctx);
                syncToolGate(ctx);
                syncIndicator(ctx);
                syncBanner(ctx);
                const mode = resolveMode();
                if (mode.worker.kind === "explicit-worker") {
                    report(ctx, "First Mate override saved, but coordinator guidance is suppressed by --firstmate-worker. Workers follow their assignment and ordinary project and host instructions.", "warning");
                }
                else if (mode.worker.kind === "worker") {
                    report(ctx, `First Mate override saved, but coordinator guidance is suppressed in this Core worker session (pi.task=${mode.worker.task}). Workers follow their assignment and ordinary project and host instructions.`, "warning");
                }
                else if (mode.worker.kind === "unknown") {
                    report(ctx, `First Mate is on by explicit session override. The Core worker check failed (${mode.worker.message}), so the configured default is not applied to a possible worker; your explicit override still applies.`, "warning");
                }
                else if (!loadPolicy()) {
                    report(ctx, `First Mate is on for this session, but its policy could not be read from ${POLICY_DISPLAY_PATH}: ${policyError}. No coordinator guidance is injected.`, "error");
                }
                else {
                    report(ctx, `First Mate is on for this session. ${SKILL_REMINDER} Conversation, decisions and quick inspection stay local; project execution goes to workers.`, "info");
                }
                return;
            }
            if (action === "off") {
                saveOverride(false, ctx);
                syncToolGate(ctx);
                offRequestPrepared = false;
                syncIndicator(ctx);
                syncBanner(ctx);
                report(ctx, "First Mate is off for this session. Earlier coordinator guidance is superseded; ordinary project and host instructions apply.", "info");
                return;
            }
            saveOverride(null, ctx);
            syncToolGate(ctx);
            syncIndicator(ctx);
            syncBanner(ctx);
            const mode = resolveMode();
            const state = mode.suppressed
                ? "off because this is a verified worker session"
                : mode.uncertain
                    ? "off because the Core worker check failed"
                    : mode.effective
                        ? "on"
                        : "off";
            report(ctx, `First Mate now follows the configured default: ${state}.`, mode.suppressed || mode.uncertain ? "warning" : "info");
        },
    });
    pi.registerCommand(CLOSE_COMMAND_NAME, {
        description: "Record the worker close retrospective before final handoff",
        handler: async (args, ctx) => {
            refreshConfig();
            await ensureWorkerKnown();
            if (args.trim() !== "") {
                report(ctx, CLOSE_USAGE, "warning");
                return;
            }
            const mode = resolveMode();
            if (mode.effective) {
                report(ctx, CLOSE_COORDINATOR_NOTE, "warning");
                return;
            }
            const run = closeRunText(ctx, mode);
            if ("error" in run) {
                report(ctx, run.error, "error");
                return;
            }
            pi.sendUserMessage(run.text, { deliverAs: "followUp" });
            report(ctx, `Close retrospective started for session ${ctx.sessionManager.getSessionId()}. It records findings only: no skills, code, tasks or terminals are changed.`, "info");
        },
    });
    // A coordinator triggers this lifecycle with the backend's send tool. The
    // wrapped request would otherwise reach the model as plain text and be
    // improvised, so replace it with the same workflow the command starts.
    pi.on("input", async (event, ctx) => {
        if (!CLOSE_INPUT_REQUEST.test(event.text))
            return undefined;
        refreshConfig();
        await ensureWorkerKnown();
        const mode = resolveMode();
        if (mode.effective) {
            report(ctx, CLOSE_COORDINATOR_NOTE, "warning");
            return { action: "handled" };
        }
        const run = closeRunText(ctx, mode);
        if ("error" in run) {
            report(ctx, run.error, "error");
            return { action: "handled" };
        }
        return { action: "transform", text: run.text };
    });
    pi.on("session_start", async (_event, ctx) => {
        sessionCtx = ctx;
        refreshConfig();
        refreshSessionState(ctx);
        worker = await classifyWorker();
        coordinatorCodemodePending = resolveMode().effective && savedActiveTools !== null && !savedActiveTools.includes("codemode") && pi.getActiveTools().includes("codemode");
        loadPolicy();
        const mode = resolveMode();
        syncIndicator(ctx);
        offRequestPrepared = false;
        syncToolGate(ctx);
        syncBanner(ctx);
        if (config.kind === "invalid") {
            report(ctx, `First Mate settings problem: ${config.message}. The configured default is treated as off; fix settings.json or use /firstmate on explicitly.`, "error");
        }
        if (config.kind === "valid" && config.bannerProblem !== undefined) {
            report(ctx, `First Mate banner setting problem: ${config.bannerProblem}. The banner is off; coordinator mode is unaffected.`, "warning");
        }
        if (config.kind === "valid" && config.coordinatorSkillsProblem !== undefined) {
            report(ctx, `First Mate skills setting problem: ${config.coordinatorSkillsProblem}. Skill advertisement stays unfiltered; coordinator mode is unaffected.`, "warning");
        }
        if (mode.uncertain && mode.worker.kind === "unknown") {
            report(ctx, `First Mate could not verify whether this Core session is a task worker (${mode.worker.message}). Coordinator guidance from the configured default is not applied; use /firstmate on if this is a coordinator session.`, "warning");
        }
        if (mode.effective && !loadPolicy()) {
            report(ctx, `First Mate is on, but its policy could not be read from ${POLICY_DISPLAY_PATH}: ${policyError}. No coordinator guidance will be injected.`, "error");
        }
        else if (mode.effective) {
            report(ctx, `First Mate is on for this session. ${SKILL_REMINDER} Conversation, decisions and quick inspection stay local; project execution goes to workers.`, "info");
        }
    });
    pi.on("before_agent_start", (event, ctx) => {
        syncToolGate(ctx);
        const mode = resolveMode();
        offRequestPrepared = !mode.effective && savedActiveTools !== null;
        const options = event.systemPromptOptions;
        if (mode.effective) {
            applyCoordinatorSkills(options, ctx);
            const policy = loadPolicy();
            if (policy !== undefined) {
                options.sections[SECTION_KEY] = policy;
                guidanceEvidence = true;
                if (!options.promptGuidelines.includes(ON_GUIDELINE)) {
                    options.promptGuidelines.push(ON_GUIDELINE);
                }
            }
            else {
                delete options.sections[SECTION_KEY];
            }
            return;
        }
        delete options.sections[SECTION_KEY];
        if (guidanceEvidence && !options.promptGuidelines.includes(OFF_GUIDELINE)) {
            options.promptGuidelines.push(OFF_GUIDELINE);
        }
    });
    // `turn_end` runs after a turn's tool calls and before Pi snapshots the next
    // request's tool declarations in `prepareNextTurnWithContext`. Hiding here
    // covers direct tools registered during a multi-turn run, such as a slow MCP
    // connection that registers after `before_agent_start`.
    pi.on("turn_end", (event, ctx) => {
        syncToolGate(ctx);
        const completed = event.message.role === "assistant" &&
            event.message.stopReason !== "error" &&
            event.message.stopReason !== "aborted";
        if (!resolveMode().effective && offRequestPrepared && completed) {
            clearRestoredToolBaseline(ctx);
            offRequestPrepared = false;
        }
    });
    pi.on("tool_call", (event) => {
        if (!resolveMode().effective)
            return undefined;
        if (toolGate.permits(event.toolName))
            return undefined;
        return { block: true, reason: toolGate.reason(event.toolName) };
    });
    pi.on("session_shutdown", (_event, ctx) => {
        sessionCtx = undefined;
        publishCoordinatorMode();
        const coordinatorOnly = toolGate.coordinatorOnlyNames();
        if (savedActiveTools !== null) {
            try {
                pi.setActiveTools([...new Set([...savedActiveTools, ...pi.getActiveTools()])].filter((name) => !coordinatorOnly.has(name) && (name !== "codemode" || !coordinatorCodemodePending)));
            }
            catch {
                // Shutdown cleanup is best-effort.
            }
            savedActiveTools = null;
            savedBaselineKey = null;
        }
        offRequestPrepared = false;
        sessionCtx = undefined;
        override = null;
        guidanceEvidence = false;
        worker = undefined;
        skillWarningKey = null;
        try {
            clearBannerState(herdrAppHome(), ctx.sessionManager.getSessionId());
        }
        catch {
            // Shutdown is best-effort; a stale file is hidden by the mod's live check.
        }
        banner = undefined;
        ctx.ui.setStatus(STATUS_KEY, undefined);
    });
    pi.events.on(SCHEDULER_TOOLS_CHANGED_EVENT, () => {
        if (sessionCtx)
            syncToolGate(sessionCtx);
    });
    // Ask publishes this event synchronously after restoring the tool list it
    // captured before its read-only mode. Running the full gate (not only the
    // hide step) lets coordinator mode record that restored list as its baseline
    // before narrowing again, and lets a deferred off-mode restore finish.
    pi.events.on(ASK_GUARD_RELEASED_EVENT, () => {
        if (!sessionCtx)
            return;
        syncToolGate(sessionCtx);
    });
}

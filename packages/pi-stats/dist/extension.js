import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { isStatisticsEnabled, resolveStorage } from "./config.js";
import { StatisticsRuntimeError } from "./errors.js";
import { mergeContext, normalizeContext } from "./identity.js";
import { normalizeEntry } from "./normalize.js";
import { buildReport } from "./report.js";
import { createUsageStore } from "./store.js";
import { isDisabled } from "./util.js";
const execFileAsync = promisify(execFile);
const DEFAULT_RECONCILE_MS = 500;
function diagnosticSink(options) {
    return (code, text) => {
        const diagnostic = { code, message: text };
        try {
            options.onDiagnostic?.(diagnostic);
        }
        catch {
            // A host diagnostic sink must never affect the agent.
        }
    };
}
async function repositoryMetadata(cwd, sourceId) {
    try {
        const { stdout } = await execFileAsync("git", ["rev-parse", "--show-toplevel"], { cwd });
        const root = stdout.trim();
        if (root.length > 0) {
            return {
                repositoryKey: `${sourceId}::git::${root}`,
                repositoryLabel: root,
                repositorySource: "git",
            };
        }
    }
    catch {
        // Outside Git or an unavailable Git executable uses the source-labelled cwd fallback.
    }
    return {
        repositoryKey: `${sourceId}::cwd::${cwd}`,
        repositoryLabel: cwd,
        repositorySource: "cwd",
    };
}
export async function createUsageStatistics(options = {}) {
    const emit = diagnosticSink(options);
    const enabled = isStatisticsEnabled(options);
    const hostStore = options.store;
    let store;
    if (enabled) {
        if (hostStore) {
            store = hostStore;
        }
        else {
            try {
                store = createUsageStore(resolveStorage(options.storage));
            }
            catch {
                emit("config", "statistics storage configuration is unavailable");
                store = undefined;
            }
        }
        if (store) {
            // A failed schema/connection attempt is not silently converted to a
            // disabled runtime. Later independent events still get their own write
            // attempt and fail safely through the store.
            await store.initialize().catch((error) => {
                if (error instanceof StatisticsRuntimeError) {
                    emit(error.code === "schema-unavailable" ? "schema" : "config", error.message);
                }
                else {
                    emit("config", "statistics storage is unavailable");
                }
            });
        }
    }
    const requireStore = () => {
        if (!enabled)
            throw new StatisticsRuntimeError("disabled", "statistics collection is disabled");
        if (!store)
            throw new StatisticsRuntimeError("storage-unavailable", "statistics storage is unavailable");
        return store;
    };
    return {
        enabled: enabled && store !== undefined,
        extension(context) {
            const bound = mergeContext(options.context, context);
            return (pi) => {
                if (!bound || !store)
                    return;
                let seen;
                let currentContext;
                let effectiveContext = bound;
                let active = false;
                let timer;
                const intervalMs = parseInterval(process.env.PI_STATS_RECONCILE_MS);
                const reconcile = (ctx) => {
                    if (!active || !seen)
                        return;
                    const sessionId = ctx.sessionManager.getSessionId() ?? "";
                    const cwd = ctx.sessionManager.getCwd() ?? ctx.cwd;
                    for (const entry of ctx.sessionManager.getEntries()) {
                        if (typeof entry !== "object" || entry === null || !("id" in entry))
                            continue;
                        const id = entry.id;
                        if (typeof id !== "string" || id.length === 0 || seen.has(id))
                            continue;
                        // Mark before the attempt: a failed write is lost, never replayed.
                        seen.add(id);
                        const event = normalizeEntry(entry, {
                            ...effectiveContext,
                            sessionId,
                            cwd,
                            repositoryKey: effectiveContext.repositoryKey ?? `${effectiveContext.sourceId}::cwd::${cwd}`,
                            repositoryLabel: effectiveContext.repositoryLabel ?? cwd,
                            repositorySource: effectiveContext.repositorySource ?? "cwd",
                        });
                        if (!event)
                            continue;
                        void store
                            ?.record(event)
                            .then((result) => {
                            if (!result.ok)
                                emit("write", `statistics write failed: ${result.reason}`);
                        })
                            .catch(() => emit("write", "statistics write failed"));
                    }
                };
                pi.on("session_start", async (_event, ctx) => {
                    currentContext = ctx;
                    const cwd = ctx.sessionManager.getCwd() ?? ctx.cwd;
                    const repository = await repositoryMetadata(cwd, bound.sourceId);
                    const sessionContext = {
                        ...bound,
                        sessionId: ctx.sessionManager.getSessionId() ?? "",
                        cwd,
                        ...repository,
                    };
                    seen = new Set(ctx.sessionManager
                        .getEntries()
                        .map((entry) => entry.id)
                        .filter((id) => typeof id === "string"));
                    active = true;
                    effectiveContext = sessionContext;
                    reconcile(ctx);
                    timer = setInterval(() => {
                        if (currentContext)
                            reconcile(currentContext);
                    }, intervalMs);
                    timer.unref?.();
                });
                // These are reconcile triggers only. The interval also catches entries
                // appended with no extension event, such as idle cache warming usage.
                pi.on("message_end", (_event, ctx) => reconcile(ctx));
                pi.on("tool_result", (_event, ctx) => reconcile(ctx));
                pi.on("turn_end", (_event, ctx) => reconcile(ctx));
                pi.on("agent_settled", (_event, ctx) => reconcile(ctx));
                pi.on("session_compact", (_event, ctx) => reconcile(ctx));
                pi.on("session_tree", (_event, ctx) => reconcile(ctx));
                pi.on("cache_warming_decision", (_event, ctx) => reconcile(ctx));
                pi.on("session_shutdown", () => {
                    active = false;
                    seen = undefined;
                    currentContext = undefined;
                    if (timer)
                        clearInterval(timer);
                    timer = undefined;
                });
                pi.registerCommand("stats-status", {
                    description: "Show whether Pi Stats collection is active.",
                    handler: async (_args, ctx) => {
                        const status = store ? "Pi Stats collection is active." : "Pi Stats is disabled or storage is unavailable.";
                        if (ctx.hasUI)
                            ctx.ui.notify(status, store ? "info" : "warning");
                    },
                });
            };
        },
        async recordFreshEntries(entries, context) {
            const target = requireStore();
            const validated = normalizeContext(context);
            let recorded = 0;
            for (const entry of entries) {
                const event = normalizeEntry(entry, validated);
                if (!event)
                    continue;
                const result = await target.record(event);
                if (result.ok && result.inserted)
                    recorded += 1;
                else if (!result.ok)
                    emit("write", `statistics write failed: ${result.reason}`);
            }
            return recorded;
        },
        async report(query) {
            const target = requireStore();
            try {
                return buildReport(query, await target.select(query));
            }
            catch (error) {
                if (error instanceof StatisticsRuntimeError)
                    throw error;
                throw new StatisticsRuntimeError("query-unavailable", "statistics query is unavailable");
            }
        },
        async flush() {
            // Writes are awaited at the call site; there is no buffer to drain.
        },
        async dispose() {
            // A host-injected store stays owned by the host; closing it here would
            // also close the host's protected database boundary.
            const current = hostStore === undefined ? store : undefined;
            store = undefined;
            await current?.close();
        },
    };
}
function parseInterval(value) {
    if (value === undefined)
        return DEFAULT_RECONCILE_MS;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_RECONCILE_MS;
}
/** Default standalone Pi extension. It resolves local identity and storage once per process. */
export default async function piStatsExtension(pi) {
    if (isDisabled(process.env.PI_STATS_ENABLED))
        return;
    const { resolveLocalIdentity } = await import("./identity.js");
    const identity = await resolveLocalIdentity();
    const stats = await createUsageStatistics({ context: identity.context });
    stats.extension()(pi);
}

import { execFile } from "node:child_process";
import { readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { readArchived } from "./core.js";
import { deliveryIdentity, loadState, questionId, sessionStorage, } from "./model.js";
async function entries(dir) {
    try {
        return await readdir(dir, { withFileTypes: true });
    }
    catch (error) {
        if (error.code === "ENOENT")
            return [];
        throw error;
    }
}
async function liveDelivery(candidate, revision) {
    if (!/^[a-f0-9]{64}$/.test(revision))
        return false;
    const response = await fetch(new URL("/health", candidate), {
        redirect: "error",
        signal: AbortSignal.timeout(1000),
    });
    if (!response.ok || !response.body) {
        await response.body?.cancel();
        return false;
    }
    const reader = response.body.getReader();
    const expected = Buffer.from(revision, "utf8");
    let offset = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done)
                return offset === expected.length;
            if (offset + value.length > expected.length ||
                !expected.subarray(offset, offset + value.length).equals(value))
                return false;
            offset += value.length;
        }
    }
    finally {
        await reader.cancel().catch(() => { });
    }
}
export async function listDecisions(cwd) {
    const root = await realpath(await new Promise((resolve) => {
        execFile("git", ["rev-parse", "--show-toplevel"], { cwd }, (error, stdout) => resolve(error ? cwd : stdout.trim() || cwd));
    }));
    const records = [];
    for (const session of await entries(path.join(root, "var"))) {
        if (!session.isDirectory() ||
            !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(session.name))
            continue;
        let storage;
        let items;
        try {
            storage = await sessionStorage(root, session.name);
            items = await entries(storage.storageDir);
        }
        catch {
            continue;
        }
        for (const item of items) {
            if (!item.isDirectory())
                continue;
            try {
                questionId(item.name);
                const file = path.join(storage.storageDir, item.name, "state.json");
                if ((await realpath(file)) !== file)
                    continue;
                const state = await loadState(file, session.name);
                if (state.cwd !== root ||
                    state.questionId !== item.name ||
                    state.backend !== "local")
                    continue;
                if (typeof state.question.question !== "string" ||
                    !Array.isArray(state.question.options))
                    continue;
                const metadata = await stat(file);
                // The question directory persists when state.json is atomically replaced.
                const created = await stat(path.dirname(file));
                if (created.birthtimeMs < Date.now() - 2 * 24 * 60 * 60 * 1000)
                    continue;
                let status = state.withdrawn
                    ? "withdrawn"
                    : state.status === "failed"
                        ? "failed"
                        : state.status === "ready"
                            ? "pending"
                            : "invalid";
                let answer = null;
                try {
                    const responsePath = await realpath(state.responsePath).catch((error) => {
                        if (error.code === "ENOENT")
                            return null;
                        throw error;
                    });
                    if (responsePath !== null) {
                        if (responsePath !== state.responsePath)
                            throw new Error("Invalid answer path");
                        const archived = await readArchived(state);
                        if (typeof archived.timestamp !== "string")
                            throw new Error("Invalid answer timestamp");
                        answer = {
                            selectedLabels: archived.selectedLabels,
                            response: archived.response,
                            timestamp: archived.timestamp,
                        };
                        status = "answered";
                    }
                }
                catch {
                    status = "invalid";
                }
                let url = null;
                if (status === "pending" && state.backend === "local" && state.url) {
                    try {
                        const candidate = new URL(state.url);
                        if (candidate.protocol === "http:" &&
                            candidate.hostname === "127.0.0.1" &&
                            candidate.port &&
                            candidate.pathname === "/" &&
                            !candidate.search &&
                            !candidate.hash &&
                            !candidate.username &&
                            !candidate.password) {
                            if (typeof state.revision === "string" &&
                                (await liveDelivery(candidate, deliveryIdentity(state))))
                                url = candidate.href;
                            else
                                status = "invalid";
                        }
                        else
                            status = "invalid";
                    }
                    catch (error) {
                        status =
                            error instanceof TypeError &&
                                "cause" in error &&
                                error.cause?.code === "ECONNREFUSED"
                                ? "expired"
                                : "invalid";
                    }
                }
                else if (status === "pending")
                    status = "invalid";
                records.push({
                    questionId: item.name,
                    sessionId: session.name,
                    cwd: root,
                    title: typeof state.question.label === "string"
                        ? state.question.label
                        : state.question.question,
                    prompt: state.question.question,
                    mode: state.question.mode,
                    status,
                    ...(state.taskIds === undefined ? {} : { taskIds: state.taskIds }),
                    ...(state.withdrawn === undefined
                        ? {}
                        : { withdrawnReason: state.withdrawn.reason }),
                    url,
                    link: url ? "live" : "expired",
                    createdAt: created.birthtime.toISOString(),
                    updatedAt: metadata.mtime.toISOString(),
                    answer,
                });
            }
            catch {
                /* invalid or incomplete records are skipped */
            }
        }
    }
    return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

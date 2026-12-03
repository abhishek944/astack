import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { link, lstat, mkdir, open, readFile, realpath, unlink, writeFile, } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { ApiError, publish, records } from "./herenow.js";
import { deliveryIdentity, hash, inside, loadState, normalize, optionalJson, privateDirectory, questionId, questionPaths, save, sessionStorage, } from "./model.js";
import { dataManifest, prepare, render } from "./render.js";
export { loadState } from "./model.js";
export const cliPath = fileURLToPath(new URL("./cli.js", import.meta.url));
const children = new Map();
export const shellQuote = (value) => `'${value.replace(/'/g, "'\\''")}'`;
export function watcherCommand(statePath) {
    return [process.execPath, cliPath, "watch", "--state", statePath]
        .map(shellQuote)
        .join(" ");
}
export async function findState(id, cwd, sessionId) {
    const storage = await sessionStorage(cwd, sessionId);
    return loadState(questionPaths(storage.storageDir, id).statePath, sessionId);
}
async function startLocal(state, signal) {
    signal?.throwIfAborted();
    const child = spawn(process.execPath, [cliPath, "serve", "--state", state.statePath], { stdio: ["ignore", "ignore", "ignore", "ipc"] });
    children.set(state.statePath, child);
    child.once("exit", () => {
        if (children.get(state.statePath) === child)
            children.delete(state.statePath);
    });
    try {
        await new Promise((resolve, reject) => {
            const cleanup = () => {
                child.off("error", failed);
                child.off("exit", exited);
                child.off("message", ready);
                signal?.removeEventListener("abort", aborted);
            };
            const failed = (error) => {
                cleanup();
                reject(error);
            };
            const exited = (code) => failed(new Error(`Local question server exited before readiness (${code})`));
            const aborted = () => failed(signal?.reason instanceof Error
                ? signal.reason
                : new Error("Local question startup cancelled"));
            const ready = (message) => {
                if (typeof message === "object" &&
                    message &&
                    "ready" in message &&
                    message.ready === true) {
                    cleanup();
                    resolve();
                }
                else
                    failed(new Error("Local question server failed to start"));
            };
            child.once("error", failed);
            child.once("exit", exited);
            child.once("message", ready);
            signal?.addEventListener("abort", aborted, { once: true });
            if (signal?.aborted)
                aborted();
        });
        child.disconnect();
        child.unref();
    }
    catch (error) {
        if (child.exitCode === null && child.signalCode === null && child.pid) {
            await new Promise((resolve) => {
                child.once("exit", () => resolve());
                child.kill("SIGKILL");
            });
        }
        throw error;
    }
}
async function ensureLocalReady(file, sessionId, signal) {
    if ((await realpath(file)) !== file)
        throw new Error("Invalid decision path.");
    await loadState(file, sessionId);
    const lock = path.join(path.dirname(file), ".reopen.lock");
    const handle = await open(lock, "wx", 0o600).catch((error) => {
        if (error.code === "EEXIST")
            throw new Error("This decision is already being reopened; try again after it finishes.");
        throw error;
    });
    try {
        const state = await loadState(file, sessionId);
        if (state.backend !== "local" ||
            state.status !== "ready" ||
            !state.url ||
            !state.capability)
            throw new Error("Only ready local decisions can be opened.");
        const answered = await lstat(state.responsePath).then(() => true, (error) => {
            if (error.code === "ENOENT")
                return false;
            throw error;
        });
        if (answered)
            throw new Error("This decision already has a recorded response.");
        const url = new URL(state.url);
        if (url.protocol !== "http:" ||
            url.hostname !== "127.0.0.1" ||
            !url.port ||
            url.pathname !== "/" ||
            url.search ||
            url.hash ||
            url.username ||
            url.password ||
            !/^[a-f0-9]{64}$/.test(state.revision))
            throw new Error("The saved local delivery address is invalid.");
        let refused = false;
        try {
            const response = await fetch(new URL("/health", url), {
                redirect: "error",
                signal: signal
                    ? AbortSignal.any([signal, AbortSignal.timeout(1000)])
                    : AbortSignal.timeout(1000),
            });
            if (!response.ok || !response.body)
                throw new Error("Local delivery identity could not be verified.");
            const reader = response.body.getReader();
            const expected = Buffer.from(deliveryIdentity(state));
            let offset = 0;
            try {
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done)
                        break;
                    if (offset + value.length > expected.length ||
                        !expected.subarray(offset, offset + value.length).equals(value))
                        throw new Error("Local delivery identity mismatch.");
                    offset += value.length;
                }
                if (offset !== expected.length)
                    throw new Error("Local delivery identity mismatch.");
            }
            finally {
                await reader.cancel().catch(() => { });
            }
        }
        catch (error) {
            if (error instanceof TypeError &&
                "cause" in error &&
                error.cause?.code === "ECONNREFUSED")
                refused = true;
            else
                throw error;
        }
        if (refused) {
            if (await lstat(state.responsePath).then(() => true, (error) => {
                if (error.code === "ENOENT")
                    return false;
                throw error;
            }))
                throw new Error("This decision already has a recorded response.");
            await startLocal(state, signal);
            return loadState(file, sessionId);
        }
        return state;
    }
    finally {
        await handle.close();
        await unlink(lock);
    }
}
export async function reopenLocal(cwd, sessionId, id, signal) {
    const root = await realpath(cwd);
    const storage = await sessionStorage(root, sessionId);
    const file = questionPaths(storage.storageDir, id).statePath;
    if ((await loadState(file, sessionId)).withdrawn)
        throw new Error("This question was withdrawn and cannot be reopened.");
    const state = await ensureLocalReady(file, sessionId, signal);
    if (state.cwd !== root || !state.url)
        throw new Error("Decision does not belong to this repository.");
    return { url: state.url };
}
export async function stopLocal(file) {
    const child = children.get(file);
    if (child) {
        child.kill("SIGTERM");
        children.delete(file);
        return;
    }
    const state = await loadState(file);
    if (state.backend !== "local" || !state.url || !state.capability)
        return;
    const url = new URL(state.url);
    if (url.hostname !== "127.0.0.1" || url.protocol !== "http:")
        throw new Error("Invalid local server address");
    try {
        const response = await fetch(new URL("/stop", url), {
            method: "POST",
            headers: {
                Origin: url.origin,
                "X-Decision-Capability": state.capability,
            },
            redirect: "error",
        });
        if (!response.ok)
            throw new Error("Local server cleanup was rejected");
    }
    catch (e) {
        if (e instanceof TypeError &&
            "cause" in e &&
            e.cause?.code === "ECONNREFUSED")
            return;
        throw e;
    }
}
export async function stopOwnedChildren() {
    for (const child of children.values())
        child.kill("SIGTERM");
    children.clear();
}
/** Validate the optional task links exactly once at the boundary. */
function linkedTaskIds(value) {
    if (value === undefined)
        return undefined;
    if (!value.length)
        throw new Error("taskIds must contain at least one task ID when supplied");
    if (!value.every((id) => /^T[1-9][0-9]*$/.test(id)))
        throw new Error("taskIds must be Pi task IDs such as T12");
    if (new Set(value).size !== value.length)
        throw new Error("taskIds must not repeat a task ID");
    return value;
}
export async function submitQuestion(request, context, signal, taskIds) {
    const id = questionId(request.questionId);
    const links = linkedTaskIds(taskIds);
    const backend = context.backend;
    if (!["local", "here.now"].includes(backend))
        throw new Error("pi-decisions.backend must be local or here.now");
    const input = await prepare({ ...request, questionId: id });
    const storage = await sessionStorage(context.cwd, context.sessionId, true);
    const revision = hash(JSON.stringify({ question: input.question, assets: input.assetHashes }));
    if (backend === "here.now") {
        for (const selected_ids of [
            [],
            ...input.question.options.map((option) => [option.id]),
        ]) {
            if (Buffer.byteLength(JSON.stringify({
                question: id,
                revision,
                selected_ids: JSON.stringify(selected_ids),
                comments: "",
            }), "utf8") > 16384) {
                throw new Error("Question/option identity exceeds the mandatory here.now 16 KB answer record boundary. No publication was attempted.");
            }
        }
    }
    const questionDir = questionPaths(storage.storageDir, id);
    const statePath = questionDir.statePath;
    try {
        await mkdir(questionDir.questionDir, { mode: 0o700 });
    }
    catch (e) {
        if (e.code !== "EEXIST")
            throw e;
        const existing = await loadState(statePath, context.sessionId);
        if (existing.withdrawn)
            throw new Error("This question was withdrawn. Submit a new questionId if the decision is needed again.");
        if (existing.revision !== revision)
            throw new Error("This questionId has immutable content. Submit changed content with a new questionId.");
        if (links !== undefined &&
            existing.taskIds !== undefined &&
            existing.taskIds.join("\u0000") !== links.join("\u0000"))
            throw new Error("This question is already linked to different tasks. Link the task records to this question or submit a new questionId; existing links are never silently replaced.");
        if (links !== undefined && existing.taskIds === undefined) {
            existing.taskIds = links;
            await save(existing.statePath, existing);
        }
        if (existing.status !== "ready")
            throw new Error("Previous submission is incomplete or failed. Inspect its state before any retry; no automatic republish was attempted.");
        if (existing.backend === "local" &&
            !(await optionalJson(existing.responsePath)))
            await ensureLocalReady(statePath, context.sessionId, signal);
        return loadState(statePath, context.sessionId);
    }
    const bundleDir = questionDir.bundleDir;
    await privateDirectory(path.join(bundleDir, "assets"));
    const state = {
        version: 2,
        sessionId: context.sessionId,
        cwd: storage.cwd,
        storageDir: storage.storageDir,
        questionId: id,
        revision,
        backend,
        question: input.question,
        responsePath: questionDir.responsePath,
        statePath,
        bundleDir,
        files: [],
        status: "prepared",
        ...(links === undefined ? {} : { taskIds: links }),
    };
    if (backend === "local")
        state.capability = randomBytes(32).toString("base64url");
    const html = render(input, revision, backend, state.capability);
    await writeFile(path.join(bundleDir, "index.html"), html, { mode: 0o600 });
    state.files.push({
        path: "index.html",
        contentType: "text/html; charset=utf-8",
    });
    for (const asset of input.assets) {
        await writeFile(path.join(bundleDir, asset.path), asset.bytes, {
            mode: 0o600,
        });
        state.files.push({ path: asset.path, contentType: asset.contentType });
    }
    if (backend === "here.now") {
        await privateDirectory(path.join(bundleDir, ".herenow"));
        await writeFile(path.join(bundleDir, ".herenow", "data.json"), JSON.stringify(dataManifest()), { mode: 0o600 });
        state.files.push({
            path: ".herenow/data.json",
            contentType: "application/json",
        });
    }
    await save(statePath, state);
    try {
        if (backend === "local")
            await startLocal(state, signal);
        else
            await publish(state, signal);
    }
    catch (e) {
        const current = await loadState(statePath, context.sessionId);
        if (current.status !== "ready") {
            current.status = "failed";
            current.error = e instanceof Error ? e.message : String(e);
            await save(statePath, current);
        }
        throw e;
    }
    return loadState(statePath, context.sessionId);
}
export function submissionResult(state) {
    return {
        questionId: state.questionId,
        backend: state.backend,
        url: state.url,
        responsePath: state.responsePath,
        statePath: state.statePath,
        status: state.status,
        public: state.backend === "here.now",
        ...(state.taskIds === undefined ? {} : { taskIds: state.taskIds }),
        ...(state.withdrawn === undefined ? {} : { withdrawn: state.withdrawn }),
        warnings: state.warnings,
    };
}
/**
 * Retire an unanswered question without pretending it was answered. Stopping
 * the local delivery makes the page unavailable; a hosted page cannot be
 * unpublished, so it simply stops being awaited and re-announced.
 */
export async function withdrawQuestion(file, reason) {
    const state = await loadState(file);
    const text = reason.trim();
    if (!text)
        throw new Error("A withdrawal reason is required");
    if (await optionalJson(state.responsePath))
        throw new Error("This question already has an archived answer; withdraw cannot replace or erase it.");
    if (state.withdrawn)
        return state;
    state.withdrawn = { at: new Date().toISOString(), reason: text };
    await save(state.statePath, state);
    if (state.backend === "local")
        await stopLocal(state.statePath).catch(() => { });
    return state;
}
export async function archive(state, input, recordId = null) {
    const answer = normalize(state, input, recordId);
    const temp = `${state.responsePath}.${randomUUID()}.tmp`;
    await writeFile(temp, `${JSON.stringify(answer, null, 2)}\n`, {
        mode: 0o600,
    });
    try {
        await link(temp, state.responsePath);
    }
    catch (e) {
        if (e.code !== "EEXIST")
            throw e;
    }
    finally {
        await unlink(temp);
    }
    return readArchived(state);
}
export async function readArchived(state) {
    const answer = await optionalJson(state.responsePath);
    if (!answer ||
        answer.questionId !== state.questionId ||
        answer.revision !== state.revision ||
        answer.sessionId !== state.sessionId)
        throw new Error("Archived answer does not belong to this question");
    // Rebuild labels from trusted question data, not browser-derived fields.
    return {
        ...normalize(state, {
            question: state.questionId,
            revision: state.revision,
            selected_ids: answer.selectedIds,
            comments: answer.response,
        }, answer.recordId),
        timestamp: answer.timestamp,
    };
}
export async function checkAnswer(file, signal) {
    const state = await loadState(file);
    if (await optionalJson(state.responsePath))
        return { status: "answered", answer: await readArchived(state) };
    if (state.withdrawn)
        return { status: "withdrawn", reason: state.withdrawn.reason };
    if (state.status !== "ready")
        throw new Error("Question delivery is not ready");
    if (state.backend === "here.now") {
        for await (const record of records(state, signal)) {
            try {
                normalize(state, record.data, record.id);
            }
            catch {
                continue;
            }
            return {
                status: "answered",
                answer: await archive(state, record.data, record.id),
            };
        }
    }
    return { status: "waiting" };
}
export async function watchAnswer(file, signal) {
    try {
        for (;;) {
            try {
                const result = await checkAnswer(file, signal);
                if (result.status === "answered")
                    return { status: "answered", answer: result.answer };
                // Withdrawal is a terminal watcher outcome: stop the loop instead
                // of re-reading a retired question forever.
                if (result.status === "withdrawn")
                    return { status: "withdrawn", reason: result.reason };
            }
            catch (e) {
                if (e instanceof ApiError &&
                    e.status === 429 &&
                    e.retryAfterMs !== undefined) {
                    await delay(e.retryAfterMs, undefined, { signal });
                    continue;
                }
                throw e;
            }
            await delay(1500, undefined, { signal });
        }
    }
    finally {
        const state = await loadState(file);
        if (state.backend === "local")
            await stopLocal(file);
    }
}
export async function publicAsset(state, name) {
    const file = state.files.find((f) => f.path === name && !f.path.startsWith(".herenow/"));
    if (!file)
        return;
    const resolved = await realpath(path.join(state.bundleDir, file.path));
    if (!inside(state.bundleDir, resolved))
        throw new Error("Public asset escapes bundle");
    return { bytes: await readFile(resolved), type: file.contentType };
}

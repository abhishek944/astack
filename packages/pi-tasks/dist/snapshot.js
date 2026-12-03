import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { isTaskDependency } from "./dependency.js";
import { taskOwner } from "./ownership.js";
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const TERMINAL_ID = /^(?:[A-Za-z0-9][A-Za-z0-9._-]*\/)?t[0-9a-z]+$/;
const MAX_SNAPSHOT_BYTES = 16 * 1024 * 1024;
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const integer = (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const text = (value) => typeof value === "string" && value.trim().length > 0;
const id = (value, prefix) => typeof value === "string" && new RegExp(`^${prefix}[1-9][0-9]*$`).test(value) && integer(Number(value.slice(1)));
export function taskSnapshotPath(sessionId) {
    if (!SESSION_ID.test(sessionId))
        throw new Error("A valid Pi session ID is required for task storage.");
    return join(getAgentDir(), "tasks", `${sessionId}.json`);
}
export function emptySnapshot(sessionId, cwd) {
    return { version: 1, sessionId, cwd, updatedAt: Date.now(), nextWorkId: 1, nextTaskId: 1, works: [], todos: [], agentRunning: false };
}
/** Reject damaged files rather than silently replacing user task data. */
export function validateSnapshot(value, sessionId) {
    const invalid = () => { throw new Error("Invalid task snapshot. Restore the file from backup; it has not been overwritten."); };
    if (!object(value) || value.version !== 1 || value.sessionId !== sessionId || !text(value.cwd)
        || !integer(value.updatedAt) || !integer(value.nextWorkId) || value.nextWorkId < 1
        || !integer(value.nextTaskId) || value.nextTaskId < 1 || typeof value.agentRunning !== "boolean"
        || !Array.isArray(value.works) || value.works.length > 100 || !Array.isArray(value.todos) || value.todos.length > 500
        || (value.terminalId !== undefined && (typeof value.terminalId !== "string" || !TERMINAL_ID.test(value.terminalId))))
        return invalid();
    const works = new Set();
    for (const work of value.works) {
        if (!object(work) || !id(work.workId, "W") || works.has(work.workId) || !text(work.workName) || !text(work.workInfo)
            || !integer(work.createdAt) || !integer(work.updatedAt) || Number(work.workId.slice(1)) >= value.nextWorkId)
            return invalid();
        works.add(work.workId);
    }
    const todos = new Set();
    let running = 0;
    for (const todo of value.todos) {
        if (!object(todo) || !id(todo.taskId, "T") || todos.has(todo.taskId) || !text(todo.workId) || !works.has(todo.workId)
            || !text(todo.taskName) || !text(todo.taskInfo) || !integer(todo.createdAt) || !integer(todo.updatedAt)
            || (todo.revision !== undefined && (!integer(todo.revision) || todo.revision < 1))
            || (todo.worktree !== undefined && (typeof todo.worktree !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(todo.worktree)))
            || (todo.finalThoughts !== undefined && !text(todo.finalThoughts))
            || !["active", "blocked", "completed", "closed", "cancelled"].includes(String(todo.status))
            || Number(todo.taskId.slice(1)) >= value.nextTaskId
            || (todo.blockedReason !== undefined && todo.blockedReason !== null && !text(todo.blockedReason))
            || (todo.status !== "blocked" && todo.blockedReason != null)
            || (todo.dependentOn !== undefined && (todo.status !== "blocked" || !isTaskDependency(todo.dependentOn)))
            || (todo.blockedAt !== undefined && (todo.status !== "blocked" || !integer(todo.blockedAt)))
            || (todo.decisionQuestionId !== undefined && (todo.status !== "blocked" || todo.dependentOn !== "user-decision" || typeof todo.decisionQuestionId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/u.test(todo.decisionQuestionId)))
            || (todo.completionPercent != null && (!integer(todo.completionPercent) || todo.completionPercent > 100))
            || ((todo.status === "completed" || todo.status === "closed") && todo.completionPercent !== 100)
            || (todo.status !== "completed" && todo.status !== "closed" && todo.completionPercent === 100)
            || (todo.elapsedMs != null && !integer(todo.elapsedMs)))
            return invalid();
        if (todo.goal !== undefined) {
            if (!object(todo.goal) || !text(todo.goal.goal) || !Array.isArray(todo.goal.criteria) || todo.goal.criteria.length === 0
                || !todo.goal.criteria.every(text) || !integer(todo.goal.revision) || todo.goal.revision < 1)
                return invalid();
            if (todo.goal.confirmation !== undefined && (!object(todo.goal.confirmation) || todo.goal.confirmation.revision !== todo.goal.revision
                || !text(todo.goal.confirmation.questionId) || !text(todo.goal.confirmation.answeredAt)))
                return invalid();
        }
        if (todo.lifecycleDecisions !== undefined && (!Array.isArray(todo.lifecycleDecisions) || todo.lifecycleDecisions.some((decision) => !object(decision) || !["cancel", "reopen"].includes(String(decision.action)) || !text(decision.questionId) || !text(decision.answeredAt) || (decision.reason !== undefined && !text(decision.reason)))))
            return invalid();
        if (todo.workerClose !== undefined) {
            const close = todo.workerClose;
            if (!object(close) || (close.request === undefined && close.outcome === undefined))
                return invalid();
            const request = close.request;
            if (request !== undefined && (!object(request) || typeof request.terminalId !== "string" || !TERMINAL_ID.test(request.terminalId) || !integer(request.turn) || !integer(request.requestedAt)))
                return invalid();
            if (close.outcome !== undefined && close.outcome !== "not-run-absent" && close.outcome !== "unverified-absent" && close.outcome !== "completed")
                return invalid();
        }
        if (todo.closeoutAttempts !== undefined) {
            if (!Array.isArray(todo.closeoutAttempts))
                return invalid();
            for (const attempt of todo.closeoutAttempts) {
                if (!object(attempt) || !text(attempt.questionId) || !Array.isArray(attempt.batchTaskIds) || !attempt.batchTaskIds.length || !attempt.batchTaskIds.every((item) => id(item, "T")) || new Set(attempt.batchTaskIds).size !== attempt.batchTaskIds.length || !attempt.batchTaskIds.includes(todo.taskId) || !integer(attempt.taskRevision) || !text(attempt.taskName) || !text(attempt.limits)
                    || !object(attempt.goal) || !text(attempt.goal.goal) || !integer(attempt.goal.revision) || !Array.isArray(attempt.goal.criteria) || !attempt.goal.criteria.length || !attempt.goal.criteria.every(text)
                    || !object(attempt.goal.confirmation) || attempt.goal.confirmation.revision !== attempt.goal.revision || !text(attempt.goal.confirmation.questionId) || !text(attempt.goal.confirmation.answeredAt)
                    || !Array.isArray(attempt.results) || attempt.results.length !== attempt.goal.criteria.length
                    || attempt.results.some((result) => !object(result) || !text(result.criterion) || !text(result.result) || !text(result.evidence))
                    || (attempt.decision !== undefined && (!object(attempt.decision) || typeof attempt.decision.approved !== "boolean" || !text(attempt.decision.answeredAt) || typeof attempt.decision.feedback !== "string"))
                    || (attempt.workerClose !== undefined && attempt.workerClose !== "not-run-absent" && attempt.workerClose !== "unverified-absent" && attempt.workerClose !== "completed")
                    || (attempt.workerCloseRequest !== undefined && (!object(attempt.workerCloseRequest) || typeof attempt.workerCloseRequest.terminalId !== "string" || !TERMINAL_ID.test(attempt.workerCloseRequest.terminalId) || !integer(attempt.workerCloseRequest.turn) || !integer(attempt.workerCloseRequest.requestedAt))))
                    return invalid();
                const criteria = attempt.goal.criteria;
                if (attempt.results.some((result, index) => !object(result) || result.criterion !== criteria[index]))
                    return invalid();
            }
        }
        if (todo.delegatedTimes !== undefined) {
            if (!Array.isArray(todo.delegatedTimes))
                return invalid();
            const reports = new Set();
            for (const source of todo.delegatedTimes) {
                if (!object(source) || !text(source.reportPath) || reports.has(source.reportPath)
                    || (source.reportRoot !== undefined && (!text(source.reportRoot) || !isAbsolute(source.reportRoot)))
                    || (source.elapsedMs !== null && !integer(source.elapsedMs))
                    || (source.workerSessionId !== undefined && (typeof source.workerSessionId !== "string" || !SESSION_ID.test(source.workerSessionId))))
                    return invalid();
                reports.add(source.reportPath);
            }
        }
        if (todo.workingSince !== undefined) {
            if (!integer(todo.workingSince) || !value.agentRunning || value.focusedTaskId !== todo.taskId || todo.status !== "active" || taskOwner(todo.taskInfo) !== "self")
                return invalid();
            running += 1;
        }
        todos.add(todo.taskId);
    }
    if (running > 1 || (value.focusedTaskId !== undefined && (!id(value.focusedTaskId, "T") || !todos.has(value.focusedTaskId))))
        return invalid();
    if (value.focusedTaskId !== undefined) {
        const focused = value.todos.find((todo) => todo.taskId === value.focusedTaskId);
        if (focused?.status !== "active" || taskOwner(focused.taskInfo) !== "self")
            return invalid();
    }
}
/** Only ENOENT is an uninitialized store; parse/identity/permission failures propagate. */
export function readSnapshot(path, sessionId) {
    let contents;
    try {
        const stat = lstatSync(path);
        if (!stat.isFile() || stat.size > MAX_SNAPSHOT_BYTES)
            throw new Error("Task snapshot must be a regular file no larger than 16 MiB.");
        contents = readFileSync(path, "utf8");
    }
    catch (error) {
        if (error.code === "ENOENT")
            return undefined;
        throw error;
    }
    let snapshot;
    try {
        snapshot = JSON.parse(contents);
    }
    catch {
        throw new Error("Task snapshot is not valid JSON. It has not been overwritten.");
    }
    validateSnapshot(snapshot, sessionId);
    return snapshot;
}
/** One synchronous Pi writer, atomic replacement; Herdr is a reader only. */
export function writeSnapshot(path, snapshot) {
    validateSnapshot(snapshot, snapshot.sessionId);
    const data = `${JSON.stringify(snapshot, null, 2)}\n`;
    if (Buffer.byteLength(data) > MAX_SNAPSHOT_BYTES)
        throw new Error("Task snapshot exceeds 16 MiB; no changes were saved.");
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const temporary = `${path}.${randomUUID()}.tmp`;
    try {
        writeFileSync(temporary, data, { flag: "wx", mode: 0o600 });
        renameSync(temporary, path);
    }
    finally {
        try {
            unlinkSync(temporary);
        }
        catch { /* Preserve the original write error if cleanup also fails. */ }
    }
}

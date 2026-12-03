import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { isAbsolute, join, parse, resolve, sep } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";

export interface WorktreeService {
  name: string;
  url: string;
  port: number;
  health: "unknown" | "healthy" | "unhealthy";
  createdAt: number;
  updatedAt: number;
}

export interface WorktreeMetadata {
  version: 1;
  sessionId: string;
  name: string;
  path: string;
  branch: string;
  baseBranch: string;
  status: "creating" | "active" | "idle" | "error" | "unknown";
  taskIds: string[];
  owner: { sessionId: string; workId: string; taskId: string } | null;
  services: WorktreeService[];
  createdAt: number;
  updatedAt: number;
}

const COMPONENT = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const TASK = /^T[1-9][0-9]*$/;
const WORK = /^W[1-9][0-9]*$/;
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string" && value.trim() === value && value.length > 0 && !value.includes("\0");
const timestamp = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function hasKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key)) && keys.every((key) => Object.hasOwn(value, key));
}

export function validateWorktreeMetadata(value: unknown, sessionId: string, name: string): asserts value is WorktreeMetadata {
  const invalid = (): never => { throw new Error("Invalid worktree metadata; existing data has not been overwritten."); };
  if (!COMPONENT.test(sessionId) || !COMPONENT.test(name) || !object(value)
    || !hasKeys(value, ["version", "sessionId", "name", "path", "branch", "baseBranch", "status", "taskIds", "owner", "services", "createdAt", "updatedAt"])
    || value.version !== 1 || value.sessionId !== sessionId || value.name !== name
    || !text(value.path) || !isAbsolute(value.path) || !text(value.branch) || !text(value.baseBranch)
    || !["creating", "active", "idle", "error", "unknown"].includes(String(value.status))
    || !timestamp(value.createdAt) || !timestamp(value.updatedAt) || value.updatedAt < value.createdAt
    || !Array.isArray(value.taskIds) || !value.taskIds.every((id) => typeof id === "string" && TASK.test(id))
    || new Set(value.taskIds).size !== value.taskIds.length || !Array.isArray(value.services)) return invalid();
  if (value.owner !== null) {
    if (!object(value.owner) || !hasKeys(value.owner, ["sessionId", "workId", "taskId"])
      || typeof value.owner.sessionId !== "string" || !COMPONENT.test(value.owner.sessionId)
      || typeof value.owner.workId !== "string" || !WORK.test(value.owner.workId)
      || typeof value.owner.taskId !== "string" || !TASK.test(value.owner.taskId)) return invalid();
  }
  const names = new Set<string>();
  for (const service of value.services) {
    if (!object(service) || !hasKeys(service, ["name", "url", "port", "health", "createdAt", "updatedAt"])
      || !text(service.name) || names.has(service.name) || !text(service.url)
      || typeof service.port !== "number" || !Number.isInteger(service.port) || service.port < 1 || service.port > 65535
      || !["unknown", "healthy", "unhealthy"].includes(String(service.health))
      || !timestamp(service.createdAt) || !timestamp(service.updatedAt) || service.updatedAt < service.createdAt) return invalid();
    try {
      const url = new URL(service.url);
      if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return invalid();
    } catch { return invalid(); }
    names.add(service.name);
  }
}

function rejectSymlinks(path: string): void {
  const absolute = resolve(path);
  const root = parse(absolute).root;
  let current = root;
  for (const component of absolute.slice(root.length).split(sep).filter(Boolean)) {
    current = join(current, component);
    try {
      if (lstatSync(current).isSymbolicLink()) throw new Error("Worktree metadata path contains a symbolic link.");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
  }
}

export function worktreeMetadataPath(sessionId: string, name: string): string {
  if (!COMPONENT.test(sessionId) || !COMPONENT.test(name)) throw new Error("A valid session ID and worktree name are required.");
  return join(getAgentDir(), "worktrees", sessionId, `${name}.json`);
}

export function readWorktreeMetadata(sessionId: string, name: string): WorktreeMetadata | undefined {
  const path = worktreeMetadataPath(sessionId, name);
  rejectSymlinks(path);
  let data: string;
  try {
    if (!lstatSync(path).isFile()) throw new Error("Worktree metadata must be a regular file.");
    data = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  let value: unknown;
  try { value = JSON.parse(data); } catch { throw new Error("Invalid worktree metadata JSON; existing data has not been overwritten."); }
  validateWorktreeMetadata(value, sessionId, name);
  return value;
}

/** Atomic replacement. The caller serializes updates for the owning session. */
export function writeWorktreeMetadata(metadata: WorktreeMetadata): void {
  validateWorktreeMetadata(metadata, metadata.sessionId, metadata.name);
  const path = worktreeMetadataPath(metadata.sessionId, metadata.name);
  // Refuse to replace damaged or non-regular metadata.
  readWorktreeMetadata(metadata.sessionId, metadata.name);
  mkdirSync(join(getAgentDir(), "worktrees", metadata.sessionId), { recursive: true, mode: 0o700 });
  rejectSymlinks(path);
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, `${JSON.stringify(metadata, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    renameSync(temporary, path);
  } finally {
    try { unlinkSync(temporary); } catch { /* Preserve the original write error. */ }
  }
}

import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, parse, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { getAgentDir } from "@earendil-works/pi-coding-agent";

const exec = promisify(execFile);
const COMPONENT = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

async function git(cwd: string, args: string[], signal?: AbortSignal): Promise<string> {
  const { stdout } = await exec("git", args, { cwd, signal, encoding: "utf8" });
  return stdout.trim();
}

async function rejectSymlinks(path: string): Promise<void> {
  const absolute = resolve(path);
  const root = parse(absolute).root;
  let current = root;
  for (const component of absolute.slice(root.length).split(sep).filter(Boolean)) {
    current = join(current, component);
    const entry = await lstat(current).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    if (entry?.isSymbolicLink()) throw new Error("Worktree reservation or destination contains a symbolic link.");
    if (!entry) return;
  }
}

export interface WorktreeLease {
  name: string;
  path: string;
  branch: string;
  baseBranch: string;
  lockDir: string;
  token: string;
}

/**
 * Provision one detached checkout and exclusively reserve it for a source writer.
 * A crash leaves a conservative lock, rather than risking two writers. The caller
 * must release only after it has verified that its worker is no longer running.
 */
export async function acquireWorktree(input: { cwd: string; name: string; signal?: AbortSignal }): Promise<WorktreeLease> {
  if (!COMPONENT.test(input.name)) throw new Error("Invalid worktree name.");
  const root = await realpath(await git(input.cwd, ["rev-parse", "--show-toplevel"], input.signal));
  const commonOutput = await git(root, ["rev-parse", "--git-common-dir"], input.signal);
  const common = await realpath(isAbsolute(commonOutput) ? commonOutput : resolve(root, commonOutput));
  const repositoryId = createHash("sha256").update(common).digest("hex");
  const firstWorktree = (await git(root, ["worktree", "list", "--porcelain", "-z"], input.signal)).split("\0")[0];
  if (!firstWorktree?.startsWith("worktree ")) throw new Error("Git did not report the main worktree.");
  const mainRoot = await realpath(firstWorktree.slice("worktree ".length));
  const target = join(dirname(mainRoot), ".pi-worktrees", `${basename(mainRoot)}-${repositoryId}`, input.name);
  const lockDir = join(getAgentDir(), "worktrees", "locks", createHash("sha256").update(target).digest("hex"));
  await rejectSymlinks(lockDir);
  await rejectSymlinks(target);
  await mkdir(dirname(lockDir), { recursive: true, mode: 0o700 });
  try { await mkdir(lockDir, { mode: 0o700 }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error("This worktree already has an active or unverified source writer; refusing concurrent use.");
    throw error;
  }
  const token = randomUUID();
  try {
    await writeFile(join(lockDir, "owner.json"), `${JSON.stringify({ token, path: target })}\n`, { flag: "wx", mode: 0o600 });
    const branch = await git(root, ["symbolic-ref", "--quiet", "--short", "HEAD"], input.signal).catch(() => "HEAD");
    const existing = await lstat(target).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    if (existing === undefined) {
      await mkdir(dirname(target), { recursive: true, mode: 0o700 });
      await rejectSymlinks(target);
      // --detach uses the current commit without creating or moving a branch.
      await git(root, ["worktree", "add", "--detach", target, "HEAD"], input.signal);
    } else if (!existing.isDirectory() || existing.isSymbolicLink()) {
      throw new Error("Worktree destination is not a real directory.");
    }
    const actual = await realpath(target);
    const actualRoot = await realpath(await git(actual, ["rev-parse", "--show-toplevel"], input.signal));
    const actualCommonOutput = await git(actual, ["rev-parse", "--git-common-dir"], input.signal);
    const actualCommon = await realpath(isAbsolute(actualCommonOutput) ? actualCommonOutput : resolve(actual, actualCommonOutput));
    if (actual !== target || actualRoot !== actual || actualCommon !== common) throw new Error("The destination is not the expected checkout of this repository.");
    const listed = await git(root, ["worktree", "list", "--porcelain", "-z"], input.signal);
    if (!listed.split("\0").includes(`worktree ${actual}`)) throw new Error("The destination is not registered as a Git worktree.");
    await git(actual, ["rev-parse", "--verify", "HEAD"], input.signal);
    const attached = await git(actual, ["symbolic-ref", "--quiet", "HEAD"], input.signal).then(() => true, (error: unknown) => {
      if (error !== null && typeof error === "object" && "code" in error && error.code === 1) return false;
      throw error;
    });
    if (attached) throw new Error("Refusing to reuse an attached worktree; detach it explicitly without discarding changes before retrying.");
    return { name: input.name, path: actual, branch: "HEAD", baseBranch: branch || "HEAD", lockDir, token };
  } catch (error) {
    await releaseWorktree({ lockDir, token, path: target }).catch(() => undefined);
    throw error;
  }
}

/** Release only the exact reservation returned by acquireWorktree. */
export async function releaseWorktree(lease: Pick<WorktreeLease, "lockDir" | "token" | "path">, options?: { allowMissing?: boolean }): Promise<void> {
  const expected = join(getAgentDir(), "worktrees", "locks", createHash("sha256").update(lease.path).digest("hex"));
  if (resolve(lease.lockDir) !== resolve(expected)) throw new Error("Worktree reservation path does not match its checkout.");
  await rejectSymlinks(lease.lockDir);
  try { await lstat(lease.lockDir); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT" && options?.allowMissing === true) return;
    throw error;
  }
  const info: unknown = JSON.parse(await readFile(join(lease.lockDir, "owner.json"), "utf8"));
  if (!info || typeof info !== "object" || !("token" in info) || !("path" in info) || info.token !== lease.token || info.path !== lease.path) {
    throw new Error("Worktree reservation identity does not match; refusing release.");
  }
  const stat = await lstat(lease.lockDir);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Worktree reservation is not a real directory.");
  await rm(lease.lockDir, { recursive: true });
}

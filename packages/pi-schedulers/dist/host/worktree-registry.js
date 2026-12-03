import { randomUUID } from "node:crypto";
import { link, lstat, mkdir, unlink, writeFile } from "node:fs/promises";
import { isAbsolute, join, parse, resolve, sep } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
/** Register a newly created scheduler checkout without asserting worker liveness. */
export async function registerWorktree(input) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(input.sessionId) || !isAbsolute(input.path) || !input.branch || !input.baseBranch) {
        throw new Error("Invalid scheduler worktree registration.");
    }
    const directory = join(getAgentDir(), "worktrees", input.sessionId);
    const absolute = resolve(directory);
    let current = parse(absolute).root;
    for (const component of absolute.slice(current.length).split(sep).filter(Boolean)) {
        current = join(current, component);
        const entry = await lstat(current).catch((error) => {
            if (error.code === "ENOENT")
                return undefined;
            throw error;
        });
        if (entry?.isSymbolicLink())
            throw new Error("Worktree registry path contains a symbolic link.");
        if (!entry) {
            try {
                await mkdir(current, { mode: 0o700 });
            }
            catch (error) {
                if (error.code !== "EEXIST")
                    throw error;
            }
            const created = await lstat(current);
            if (!created.isDirectory() || created.isSymbolicLink())
                throw new Error("Worktree registry path is not a directory.");
        }
        else if (!entry.isDirectory())
            throw new Error("Worktree registry path is not a directory.");
    }
    const now = Date.now();
    const metadata = {
        version: 1, sessionId: input.sessionId, name: input.sessionId, path: input.path,
        branch: input.branch, baseBranch: input.baseBranch, status: "unknown", taskIds: [], owner: null,
        services: [], createdAt: now, updatedAt: now,
    };
    const destination = join(directory, `${input.sessionId}.json`);
    const temporary = join(directory, `.${randomUUID()}.tmp`);
    try {
        await writeFile(temporary, `${JSON.stringify(metadata, null, 2)}\n`, { flag: "wx", mode: 0o600 });
        await link(temporary, destination);
    }
    finally {
        await unlink(temporary).catch(() => undefined);
    }
}

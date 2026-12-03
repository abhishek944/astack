import { readdir } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { readWorktreeMetadata } from "./worktree-metadata.js";
/** List valid local records; the native view still takes checkout identity from Git. */
async function list() {
    const agentDir = process.argv[2];
    if (!agentDir || !isAbsolute(agentDir))
        throw new Error("An absolute agent directory is required.");
    process.env.PI_CODING_AGENT_DIR = agentDir;
    const root = join(getAgentDir(), "worktrees");
    const sessions = await readdir(root, { withFileTypes: true }).catch((error) => {
        if (error.code === "ENOENT")
            return [];
        throw error;
    });
    const result = [];
    for (const session of sessions) {
        if (!session.isDirectory() || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(session.name))
            continue;
        const files = await readdir(join(root, session.name), { withFileTypes: true }).catch(() => []);
        for (const file of files) {
            if (!file.isFile() || !/^[A-Za-z0-9][A-Za-z0-9_-]*\.json$/.test(file.name))
                continue;
            try {
                const value = readWorktreeMetadata(session.name, file.name.slice(0, -5));
                if (value)
                    result.push(value);
            }
            catch { /* Preserve and skip a malformed record without hiding Git checkouts. */ }
        }
    }
    process.stdout.write(`${JSON.stringify(result)}\n`);
}
list().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
});

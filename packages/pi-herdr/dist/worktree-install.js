import { constants } from "node:fs";
import { lstat, mkdir, open, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, parse, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
function* walk(node) {
    yield node;
    for (const child of node.children ?? [])
        yield* walk(child);
}
async function rejectSymlinks(path) {
    const absolute = resolve(path);
    let current = parse(absolute).root;
    for (const part of absolute.slice(current.length).split(sep).filter(Boolean)) {
        current = join(current, part);
        const entry = await lstat(current).catch((error) => {
            if (error.code === "ENOENT")
                return undefined;
            throw error;
        });
        if (!entry)
            return;
        if (entry.isSymbolicLink())
            throw new Error("Worktrees installation path contains a symbolic link; refusing to follow it.");
    }
}
/** Install separately from Herdr's own worktree dialog, preserving custom assets and layout. */
export async function installWorktrees(appHome = process.env.HERDR_APP_HOME || join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "herdr-app")) {
    await rejectSymlinks(join(appHome, "shared.json"));
    const shared = JSON.parse(await readFile(join(appHome, "shared.json"), "utf8"));
    const name = shared && typeof shared === "object" && "layout" in shared && typeof shared.layout === "string" ? shared.layout : "main";
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name))
        throw new Error("Invalid active layout name.");
    const layoutPath = join(appHome, "layouts", `${name}.json`);
    await rejectSymlinks(layoutPath);
    const original = await lstat(layoutPath);
    if (!original.isFile() || original.nlink !== 1)
        throw new Error("The layout must be a regular file without additional hard links.");
    const raw = await readFile(layoutPath, "utf8");
    const tree = JSON.parse(raw);
    if (!tree.cloned_from || typeof tree.cloned_from !== "object")
        throw new Error("Clone the active layout before installing Worktrees.");
    const nodes = [...walk(tree)];
    const body = nodes.find((node) => node.id === "panel-body" && node.type === "stack");
    const bar = nodes.find((node) => node.type === "row" && node.children?.some((child) => child.content?.mod === "tabs"));
    if (!body?.children || !bar?.children || !["files", "changes"].every((id) => body.children?.some((node) => node.id === id)))
        throw new Error("The active layout has no native Files/Changes panel and tab bar.");
    for (const id of ["worktrees", "worktrees-bar"]) {
        const existing = nodes.find((node) => node.id === id);
        if (existing && existing.content?.mod !== "pi-worktrees")
            throw new Error(`Layout already uses ${id}; nothing was changed.`);
    }
    const source = fileURLToPath(new URL("../herdr/worktree/", import.meta.url));
    const target = join(appHome, "mods", "pi-worktrees");
    await rejectSymlinks(target);
    const files = await Promise.all(["main.js", "mod.json"].map(async (name) => ({ name, text: await readFile(join(source, name), "utf8") })));
    files.push({ name: "host.json", text: `${JSON.stringify({ command: process.execPath, args: [fileURLToPath(new URL("./worktree-list.js", import.meta.url)), getAgentDir()] })}\n` });
    const missing = [];
    for (const file of files) {
        await rejectSymlinks(join(target, file.name));
        const existing = await readFile(join(target, file.name), "utf8").catch((error) => {
            if (error.code === "ENOENT")
                return null;
            throw error;
        });
        if (existing !== null && existing !== file.text)
            throw new Error(`Existing pi-worktrees/${file.name} differs; preserve it before installing.`);
        if (existing === null)
            missing.push(file);
    }
    await mkdir(target, { recursive: true });
    for (const file of missing)
        await writeFile(join(target, file.name), file.text, { flag: "wx" });
    if (!nodes.some((node) => node.id === "worktrees"))
        body.children.push({ id: "worktrees", type: "block", content: { mod: "pi-worktrees", props: { slot: "panel" } } });
    if (!nodes.some((node) => node.id === "worktrees-bar"))
        bar.children.push({ id: "worktrees-bar", type: "block", content: { mod: "pi-worktrees", props: { slot: "bar" } }, ...{ size: { px: 100 } } });
    const next = `${JSON.stringify(tree, null, 2)}\n`;
    if (next === raw)
        return `Worktrees is already installed in ${name}.`;
    const backup = `${layoutPath}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    await writeFile(backup, raw, { flag: "wx" });
    await rejectSymlinks(layoutPath);
    const handle = await open(layoutPath, constants.O_RDWR | constants.O_NOFOLLOW);
    try {
        const current = await handle.stat();
        if (!current.isFile() || current.nlink !== 1 || current.dev !== original.dev || current.ino !== original.ino)
            throw new Error(`Layout identity changed during installation. Backup: ${backup}`);
        if (await handle.readFile("utf8") !== raw)
            throw new Error(`Layout changed during installation; no layout was written. Backup: ${backup}`);
        const bytes = Buffer.from(next);
        let offset = 0;
        while (offset < bytes.length) {
            const result = await handle.write(bytes, offset, bytes.length - offset, offset);
            if (result.bytesWritten === 0)
                throw new Error(`Could not write layout. Backup: ${backup}`);
            offset += result.bytesWritten;
        }
        await handle.truncate(bytes.length);
    }
    finally {
        await handle.close();
    }
    return `Worktrees installed in ${name}. Layout backup: ${backup}`;
}

import { spawn } from "node:child_process";
import { mkdir, readdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface HostEnv {
  appHome?: string;
}

export interface LayoutNode {
  id?: string;
  type?: string;
  content?: { mod?: string; props?: Record<string, unknown> };
  children?: LayoutNode[];
  size?: unknown;
  cloned_from?: unknown;
  [key: string]: unknown;
}

export interface InstallReport {
  appHome: string;
  modDirectory: string;
  written: string[];
  identical: string[];
  drifted: string[];
  layout: { name: string; path: string | null; backup: string | null; changed: boolean; note: string };
  check: { ran: boolean; ok: boolean; output: string };
}

const MOD = "pi-stats";
const BAR = "stats-bar";
const BAR_PX = 72;
const MANIFEST = "pi-stats-assets.json";
const GENERATED = new Set(["jsconfig.json"]);

export function appHome(env: HostEnv = {}): string {
  return env.appHome ?? process.env.HERDR_APP_HOME ?? `${process.env.HOME ?? ""}/.config/herdr-app`;
}

function layoutsDirectory(env: HostEnv): string {
  return join(appHome(env), "layouts");
}

function modDirectory(env: HostEnv): string {
  return join(appHome(env), "mods", MOD);
}

function sharedPath(env: HostEnv): string {
  return join(appHome(env), "shared.json");
}

async function sourceDirectory(): Promise<string> {
  return fileURLToPath(new URL("../../herdr/pi-stats/", import.meta.url));
}

function* walk(node: LayoutNode): Generator<LayoutNode> {
  yield node;
  for (const child of node.children ?? []) yield* walk(child);
}

async function listFiles(directory: string, prefix = ""): Promise<Array<{ relative: string; contents: Buffer }>> {
  const assets: Array<{ relative: string; contents: Buffer }> = [];
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      assets.push(...(await listFiles(join(directory, entry.name), relative)));
      continue;
    }
    if (!entry.isFile() || GENERATED.has(entry.name) || entry.name.endsWith(".d.ts")) continue;
    assets.push({ relative, contents: await readFile(join(directory, entry.name)) });
  }
  return assets;
}

/** Put the Stats bar immediately after the native tabs entry; the page itself opens as a native tab. */
export function patchLayout(root: LayoutNode): { root: LayoutNode; changed: boolean; note: string } {
  const host = [...walk(root)].find(
    (node) => node.type === "row" && node.children?.some((child) => child.content?.mod === "tabs"),
  );
  if (!host) return { root, changed: false, note: "this layout has no tab bar; nothing was changed" };
  const bars = [...walk(root)].filter(
    (node) => node.content?.mod === MOD && node.content?.props?.slot === "bar",
  );
  const children = [...(host.children ?? [])];
  const anchor = children.find((child) => child.content?.mod === "tabs");
  if (!anchor) return { root, changed: false, note: "this layout has no tab bar; nothing was changed" };
  const only = bars.length === 1 ? bars[0] : undefined;
  if (
    only &&
    children.indexOf(only) === children.indexOf(anchor) + 1 &&
    only.id === BAR &&
    (only.size as { px?: number } | undefined)?.px === BAR_PX
  ) {
    return { root, changed: false, note: "Stats is already in the top bar" };
  }
  for (const node of walk(root)) {
    if (node.children) node.children = node.children.filter((child) => !bars.includes(child) && child.id !== BAR);
  }
  const bar: LayoutNode = {
    id: BAR,
    type: "block",
    size: { px: BAR_PX },
    content: { mod: MOD, props: { slot: "bar" } },
  };
  const remaining = [...(host.children ?? [])];
  const anchorIndex = remaining.indexOf(anchor);
  if (anchorIndex < 0) {
    remaining.push(bar);
  } else {
    remaining.splice(anchorIndex + 1, 0, bar);
  }
  host.children = remaining;
  return { root, changed: true, note: bars.length > 0 ? "moved Stats into the top bar" : "added Stats to the top bar" };
}

async function activeLayout(env: HostEnv): Promise<string> {
  try {
    const shared = JSON.parse(await readFile(sharedPath(env), "utf8")) as { layout?: unknown };
    if (typeof shared.layout === "string" && shared.layout.trim()) return shared.layout.trim();
  } catch {
    // No shared state yet.
  }
  return "main";
}

async function checkMod(directory: string): Promise<InstallReport["check"]> {
  return new Promise((resolve) => {
    const child = spawn("herdr-app", ["check", directory], { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => { output += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk: Buffer) => { output += chunk.toString("utf8"); });
    child.on("error", () => resolve({ ran: false, ok: false, output: "" }));
    child.on("close", (code) => resolve({ ran: true, ok: code === 0, output: output.trim() }));
  });
}

async function pruneRemoved(target: string, shipped: Set<string>): Promise<string[]> {
  const removed: string[] = [];
  let previous: unknown = null;
  try {
    previous = JSON.parse(await readFile(join(target, MANIFEST), "utf8"));
  } catch {
    return removed;
  }
  const files = (previous as { files?: unknown } | null)?.files;
  if (!Array.isArray(files)) return removed;
  for (const entry of files) {
    if (typeof entry !== "string" || entry.startsWith("/") || entry.includes("..") || shipped.has(entry)) continue;
    try {
      await unlink(join(target, entry));
      removed.push(entry);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  return removed;
}

export async function installStatsMod(options: HostEnv & { layout?: string; force?: boolean; skipCheck?: boolean } = {}): Promise<InstallReport> {
  const home = appHome(options);
  try {
    const info = await stat(home);
    if (!info.isDirectory()) throw new Error("no Herdr app home");
  } catch {
    throw new Error("No Herdr app home. Install Herdr first, or set HERDR_APP_HOME.");
  }

  const assets = await listFiles(await sourceDirectory());
  const bin = fileURLToPath(new URL("../../bin/pi-stats.js", import.meta.url));
  assets.unshift({
    relative: "host.json",
    contents: Buffer.from(`${JSON.stringify({ command: process.execPath, args: [bin] })}\n`),
  });
  const shipped = new Set(assets.map((asset) => asset.relative));
  const target = modDirectory(options);
  await pruneRemoved(target, shipped);
  const written: string[] = [];
  const identical: string[] = [];
  const drifted: string[] = [];
  for (const asset of assets) {
    const destination = join(target, asset.relative);
    await mkdir(dirname(destination), { recursive: true });
    let current: Buffer | null = null;
    try {
      current = await readFile(destination);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    if (current === null) {
      await writeFile(destination, asset.contents, { flag: "wx" });
      written.push(asset.relative);
    } else if (current.equals(asset.contents)) {
      identical.push(asset.relative);
    } else if (options.force) {
      await writeFile(destination, asset.contents);
      written.push(asset.relative);
    } else {
      drifted.push(asset.relative);
    }
  }

  const name = options.layout?.trim() || (await activeLayout(options));
  const layoutPath = join(layoutsDirectory(options), `${name}.json`);
  let layoutReport: InstallReport["layout"] = { name, path: layoutPath, backup: null, changed: false, note: "" };
  let raw: string | null = null;
  try {
    raw = await readFile(layoutPath, "utf8");
  } catch {
    raw = null;
  }
  if (raw === null) {
    layoutReport.note = "no such layout file; the mod is installed but not shown";
  } else {
    const tree = JSON.parse(raw) as LayoutNode;
    const shippedLayout = ["main", "terminals", "win98"].includes(name) && typeof tree.cloned_from !== "object";
    if (shippedLayout) {
      layoutReport.note = "Herdr owns this shipped layout; clone it first and install into the clone";
    } else {
      const patched = patchLayout(tree);
      if (patched.changed) {
        const backup = `${layoutPath}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
        await writeFile(backup, raw, "utf8");
        await writeFile(layoutPath, `${JSON.stringify(patched.root, null, 2)}\n`, "utf8");
        layoutReport = { ...layoutReport, backup, changed: true, note: patched.note };
      } else {
        layoutReport.note = patched.note;
      }
    }
  }

  const check = options.skipCheck ? { ran: false, ok: false, output: "skipped" } : await checkMod(target);
  await writeFile(join(target, MANIFEST), `${JSON.stringify({ files: [...shipped].sort() }, null, 2)}\n`);
  return { appHome: home, modDirectory: target, written, identical, drifted, layout: layoutReport, check };
}

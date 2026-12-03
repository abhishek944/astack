import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

interface LayoutNode {
	id?: string;
	type?: string;
	content?: { mod?: string; props?: Record<string, unknown> };
	children?: LayoutNode[];
	cloned_from?: unknown;
	size?: { px: number };
}
function* walk(node: LayoutNode): Generator<LayoutNode> {
	yield node;
	for (const child of node.children ?? []) yield* walk(child);
}
export async function installDecisions(): Promise<object> {
	const home =
		process.env.HERDR_APP_HOME ??
		path.join(process.env.HOME ?? "", ".config/herdr-app");
	const shared = JSON.parse(
		await readFile(path.join(home, "shared.json"), "utf8"),
	) as { layout?: unknown };
	const name = typeof shared.layout === "string" ? shared.layout : "main";
	if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name))
		throw new Error("Invalid active layout name");
	const layoutPath = path.join(home, "layouts", `${name}.json`);
	const raw = await readFile(layoutPath, "utf8");
	const layout = JSON.parse(raw) as LayoutNode;
	if (!layout.cloned_from || typeof layout.cloned_from !== "object")
		throw new Error("Clone the active layout before installing Decisions.");
	const host = [...walk(layout)].find(
		(node) =>
			node.type === "row" &&
			node.children?.some((child) => child.content?.mod === "tabs"),
	);
	if (!host?.children) throw new Error("Active layout has no top bar.");
	const target = path.join(home, "mods/pi-decisions");
	await mkdir(target, { recursive: true });
	const source = fileURLToPath(
		new URL("../herdr/pi-decisions/", import.meta.url),
	);
	const files: Record<string, string> = {
		"mod.json": await readFile(path.join(source, "mod.json"), "utf8"),
		"main.js": await readFile(path.join(source, "main.js"), "utf8"),
		"decisions.svg": await readFile(path.join(source, "decisions.svg"), "utf8"),
		"host.json": `${JSON.stringify({ command: process.execPath, args: [fileURLToPath(new URL("./cli.js", import.meta.url))] })}\n`,
	};
	for (const [file, content] of Object.entries(files)) {
		const destination = path.join(target, file);
		const previous = await readFile(destination, "utf8").catch(
			(error: NodeJS.ErrnoException) => {
				if (error.code === "ENOENT") return null;
				throw error;
			},
		);
		if (previous !== null && previous !== content)
			throw new Error(
				`Existing ${file} differs; preserve it and inspect before reinstalling.`,
			);
	}
	for (const [file, content] of Object.entries(files))
		await writeFile(path.join(target, file), content);
	const existing = [...walk(layout)].filter(
		(node) =>
			node.content?.mod === "pi-decisions" &&
			node.content.props?.slot === "bar",
	);
	for (const node of walk(layout))
		if (node.children)
			node.children = node.children.filter(
				(child) => !existing.includes(child),
			);
	const children = host.children ?? [];
	const stats = children.findIndex((node) => node.content?.mod === "pi-stats");
	const tabs = children.findIndex((node) => node.content?.mod === "tabs");
	children.splice(stats >= 0 ? stats : tabs + 1, 0, {
		id: "decisions-bar",
		type: "block",
		size: { px: existing[0]?.size?.px ?? 104 },
		content: { mod: "pi-decisions", props: { slot: "bar" } },
	});
	host.children = children;
	const next = `${JSON.stringify(layout, null, 2)}\n`;
	let backup: string | null = null;
	if (next !== raw) {
		backup = `${layoutPath}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
		await writeFile(backup, raw, { flag: "wx" });
		await writeFile(layoutPath, next);
	}
	const check = await new Promise<{ code: number | null; output: string }>(
		(resolve, reject) => {
			const child = spawn("herdr-app", ["check", target], {
				stdio: ["ignore", "pipe", "pipe"],
			});
			let output = "";
			child.stdout.on("data", (chunk: Buffer) => {
				output += chunk;
			});
			child.stderr.on("data", (chunk: Buffer) => {
				output += chunk;
			});
			child.on("error", reject);
			child.on("close", (code) => resolve({ code, output }));
		},
	);
	return { layout: name, backup, check };
}

import { readFile } from "node:fs/promises";
import { type StatisticsErrorCode, StatisticsRuntimeError } from "./errors.js";
import { createUsageStatistics } from "./extension.js";
import { installStatsMod } from "./host/install.js";
import { resolveLocalIdentity } from "./identity.js";
import type { ReportQuery, TimePreset } from "./types.js";
import { parsePreset, resolveTimeRange } from "./util.js";

const USAGE = `pi-stats — generic Pi usage statistics host

Commands:
  report [--preset last30d] [--input <query.json>]   Print a nonsecret report as JSON.
  install [--layout <name>] [--force]               Install the native Herdr Stats mod.
  help                                              Show this message.

Storage and authorization come only from trusted process configuration:
  PI_STATS_STORAGE=sqlite|postgres
  PI_STATS_SQLITE_PATH=<path>
  PI_STATS_DATABASE_URL=<private PostgreSQL URL>
  PI_STATS_SCOPE=<JSON with namespaces and userIds>
  PI_STATS_USER_ID, PI_STATS_NAMESPACE, PI_STATS_SOURCE_ID

Report input is nonsecret filter JSON. No credential is read from argv or input.
`;

function argument(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  return args[index + 1];
}

async function readQueryInput(path: string | undefined): Promise<Record<string, unknown>> {
  const raw = path ? await readFile(path, "utf8") : await new Promise<string>((resolve) => {
    let text = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => { text += String(chunk); });
    process.stdin.on("end", () => resolve(text));
  });
  const value = raw.trim() === "" ? {} : JSON.parse(raw) as unknown;
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("query input must be an object");
  return value as Record<string, unknown>;
}

function parseScope(value: unknown, namespaces: string[], userIds: string[]): { namespaces: string[]; userIds: string[] } {
  if (value === undefined) return { namespaces, userIds };
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("scope must be an object");
  const scope = value as { namespaces?: unknown; userIds?: unknown };
  const readList = (input: unknown, fallback: string[]): string[] => {
    if (input === undefined) return fallback;
    if (!Array.isArray(input) || !input.every((entry) => typeof entry === "string" && entry.trim().length > 0)) {
      throw new Error("scope lists must contain only nonempty strings");
    }
    return input;
  };
  return { namespaces: readList(scope.namespaces, namespaces), userIds: readList(scope.userIds, userIds) };
}

async function reportCommand(args: string[]): Promise<void> {
  const input = await readQueryInput(argument(args, "--input"));
  const preset = parsePreset(input.preset) ?? parsePreset(argument(args, "--preset")) ?? "last30d";
  const identity = (await resolveLocalIdentity()).context;
  const defaultNamespaces = [identity.namespace];
  const envUserIds = process.env.PI_STATS_AUTHORIZED_USER_IDS
    ?.split(",")
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
  const scopeValue = process.env.PI_STATS_SCOPE ? JSON.parse(process.env.PI_STATS_SCOPE) as unknown : undefined;
  // Standalone local reports default to all users inside the local namespace.
  // A trusted host narrows this with PI_STATS_AUTHORIZED_USER_IDS or PI_STATS_SCOPE.
  const scope = parseScope(scopeValue, defaultNamespaces, envUserIds ?? []);
  const rawFilters = input.filters;
  const filters: ReportQuery["filters"] = {};
  if (typeof rawFilters === "object" && rawFilters !== null && !Array.isArray(rawFilters)) {
    const values = rawFilters as Record<string, unknown>;
    for (const key of ["userId", "repositoryKey", "provider", "modelGroup", "thinkingLevel"] as const) {
      const value = values[key];
      if (typeof value === "string" && value.length > 0) filters[key] = value;
    }
    for (const key of ["fromMs", "toMs"] as const) {
      const value = values[key];
      if (typeof value === "number" && Number.isFinite(value)) filters[key] = value;
    }
  }
  const query: ReportQuery = { scope, time: resolveTimeRange(preset as TimePreset), filters };
  const stats = await createUsageStatistics();
  try {
    process.stdout.write(`${JSON.stringify(await stats.report(query), null, 2)}\n`);
  } finally {
    await stats.dispose();
  }
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === "help" || command === "--help") {
    process.stdout.write(USAGE);
    return;
  }
  if (command === "report") {
    await reportCommand(args);
    return;
  }
  if (command === "install") {
    const result = await installStatsMod({
      ...(argument(args, "--layout") ? { layout: argument(args, "--layout") } : {}),
      force: args.includes("--force"),
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return;
  }
  throw new Error("unknown command");
}

main().catch((error: unknown) => {
  const code: StatisticsErrorCode = error instanceof StatisticsRuntimeError ? error.code : "internal";
  const message = error instanceof StatisticsRuntimeError ? error.message : "statistics command failed";
  process.stdout.write(`${JSON.stringify({ error: { code, message } })}\n`);
  process.exitCode = 1;
});

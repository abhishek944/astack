import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { IdentitySource, StatisticsContext } from "./types.js";
import { trimmed } from "./util.js";

const IDENTITY_FILE = "identity.json";

interface PersistedIdentity {
  userId: string;
  sourceId: string;
}

async function readIdentity(directory: string): Promise<PersistedIdentity | undefined> {
  try {
    const raw = await readFile(join(directory, IDENTITY_FILE), "utf8");
    const value = JSON.parse(raw) as { userId?: unknown; sourceId?: unknown };
    const userId = trimmed(value.userId);
    const sourceId = trimmed(value.sourceId);
    return userId && sourceId ? { userId, sourceId } : undefined;
  } catch {
    return undefined;
  }
}

async function writeIdentity(directory: string, identity: PersistedIdentity): Promise<void> {
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, IDENTITY_FILE),
    `${JSON.stringify(identity, null, 2)}\n`,
    { encoding: "utf8", flag: "wx" },
  );
}

/** Resolves a stable, explicitly local identity. It never authenticates anyone. */
export async function resolveLocalIdentity(
  env: Record<string, string | undefined> = process.env,
  agentDir = getAgentDir(),
): Promise<{ context: StatisticsContext; persisted: boolean }> {
  const configuredUserId = trimmed(env.PI_STATS_USER_ID);
  const namespace = trimmed(env.PI_STATS_NAMESPACE) ?? "local";
  const configuredSource = trimmed(env.PI_STATS_SOURCE_ID);
  const directory = join(agentDir, "pi-stats");
  const existing = await readIdentity(directory);
  const persisted = existing !== undefined;
  const sourceId = configuredSource ?? existing?.sourceId ?? randomUUID();
  const userId = configuredUserId ?? existing?.userId ?? randomUUID();

  let resolvedUserId = userId;
  let resolvedSourceId = sourceId;
  if (!existing) {
    try {
      await writeIdentity(directory, { userId, sourceId });
    } catch {
      // Another process may have won the create race; use its stable values.
      const winner = await readIdentity(directory);
      resolvedUserId = configuredUserId ?? winner?.userId ?? userId;
      resolvedSourceId = winner?.sourceId ?? sourceId;
    }
  }

  return {
    persisted: persisted || existing !== undefined,
    context: {
      userId: resolvedUserId,
      identitySource: configuredUserId ? "configured-local" : "persistent-local",
      namespace,
      sourceId: resolvedSourceId,
    },
  };
}

export function normalizeContext(context: StatisticsContext): StatisticsContext {
  const userId = context.userId?.trim();
  const namespace = context.namespace?.trim();
  const sourceId = context.sourceId?.trim();
  const identitySource = context.identitySource?.trim() as IdentitySource | undefined;
  if (!userId) throw new Error("statistics userId is required");
  if (!namespace) throw new Error("statistics namespace is required");
  if (!sourceId) throw new Error("statistics sourceId is required");
  if (!identitySource) throw new Error("statistics identitySource is required");
  return { ...context, userId, namespace, sourceId, identitySource };
}

export function mergeContext(
  base: StatisticsContext | undefined,
  override: StatisticsContext | undefined,
): StatisticsContext | undefined {
  if (!base) return override ? normalizeContext(override) : undefined;
  if (!override) return normalizeContext(base);
  return normalizeContext({ ...base, ...override });
}

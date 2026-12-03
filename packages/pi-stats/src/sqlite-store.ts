import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { StatisticsRuntimeError, StatisticsSchemaError } from "./errors.js";
import type { UsageStore } from "./store.js";
import type { RecordResult, ResolvedStorageConfig, UsageEvent } from "./types.js";

const SCHEMA_VERSION = "2";

const DDL = `
CREATE TABLE IF NOT EXISTS pi_stats_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pi_stats_events (
  event_id TEXT PRIMARY KEY,
  namespace TEXT NOT NULL,
  user_id TEXT NOT NULL,
  identity_source TEXT NOT NULL,
  source_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  entry_id TEXT NOT NULL,
  operation_kind TEXT NOT NULL,
  usage_kind TEXT NOT NULL,
  event_time_ms INTEGER NOT NULL,
  observed_at_ms INTEGER NOT NULL,
  time_source TEXT NOT NULL,
  cwd TEXT NOT NULL,
  repository_key TEXT NOT NULL,
  repository_label TEXT NOT NULL,
  repository_source TEXT NOT NULL,
  provider TEXT NOT NULL,
  requested_model TEXT NOT NULL,
  response_model TEXT NOT NULL,
  model_group TEXT NOT NULL,
  thinking_level TEXT NOT NULL,
  provider_thinking_level TEXT NOT NULL,
  outcome TEXT NOT NULL,
  input_tokens REAL NOT NULL,
  output_tokens REAL NOT NULL,
  cache_read_tokens REAL NOT NULL,
  cache_write_tokens REAL NOT NULL,
  reasoning_tokens REAL,
  cache_write_1h_tokens REAL,
  usage_valid INTEGER NOT NULL,
  cost_input REAL,
  cost_output REAL,
  cost_cache_read REAL,
  cost_cache_write REAL,
  cost_total REAL,
  cost_valid INTEGER NOT NULL,
  request_count INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS pi_stats_events_identity
  ON pi_stats_events(namespace, source_id, user_id, identity_source, session_id, entry_id);
CREATE INDEX IF NOT EXISTS pi_stats_events_scope_time
  ON pi_stats_events(namespace, user_id, event_time_ms);
CREATE INDEX IF NOT EXISTS pi_stats_events_dimensions
  ON pi_stats_events(repository_key, model_group, provider, thinking_level);
`;

const INSERT = `
INSERT INTO pi_stats_events (
  event_id, namespace, user_id, identity_source, source_id, session_id, entry_id,
  operation_kind, usage_kind, event_time_ms, observed_at_ms, time_source, cwd,
  repository_key, repository_label, repository_source, provider, requested_model,
  response_model, model_group, thinking_level, provider_thinking_level, outcome,
  input_tokens, output_tokens, cache_read_tokens, cache_write_tokens,
  reasoning_tokens, cache_write_1h_tokens, usage_valid, cost_input, cost_output,
  cost_cache_read, cost_cache_write, cost_total, cost_valid, request_count
) VALUES (
  ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
  ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
)
ON CONFLICT(event_id) DO NOTHING
`;

const COLUMNS = `
  event_id, namespace, user_id, identity_source, source_id, session_id, entry_id,
  operation_kind, usage_kind, event_time_ms, observed_at_ms, time_source, cwd,
  repository_key, repository_label, repository_source, provider, requested_model,
  response_model, model_group, thinking_level, provider_thinking_level, outcome,
  input_tokens, output_tokens, cache_read_tokens, cache_write_tokens,
  reasoning_tokens, cache_write_1h_tokens, usage_valid, cost_input, cost_output,
  cost_cache_read, cost_cache_write, cost_total, cost_valid, request_count
`;

const EXPECTED_COLUMNS = COLUMNS.split(",").map((column) => column.trim());
// Compatibility checks index presence and uniqueness only. A v1 identity index
// may cover fewer columns; rebuilding it would change duplicate semantics and
// is outside this marker-only fix.
const EXPECTED_INDEXES = [
  { name: "pi_stats_events_identity", unique: true },
  { name: "pi_stats_events_scope_time", unique: false },
  { name: "pi_stats_events_dimensions", unique: false },
] as const;

interface RawRow {
  event_id: string;
  namespace: string;
  user_id: string;
  identity_source: UsageEvent["identitySource"];
  source_id: string;
  session_id: string;
  entry_id: string;
  operation_kind: UsageEvent["operationKind"];
  usage_kind: string;
  event_time_ms: number;
  observed_at_ms: number;
  time_source: UsageEvent["timeSource"];
  cwd: string;
  repository_key: string;
  repository_label: string;
  repository_source: UsageEvent["repositorySource"];
  provider: string;
  requested_model: string;
  response_model: string;
  model_group: string;
  thinking_level: string;
  provider_thinking_level: string;
  outcome: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  reasoning_tokens: number | null;
  cache_write_1h_tokens: number | null;
  usage_valid: number;
  cost_input: number | null;
  cost_output: number | null;
  cost_cache_read: number | null;
  cost_cache_write: number | null;
  cost_total: number | null;
  cost_valid: number;
  request_count: number;
}

function toEvent(row: RawRow): UsageEvent {
  const validCost = row.cost_valid === 1 &&
    row.cost_total !== null && row.cost_input !== null && row.cost_output !== null &&
    row.cost_cache_read !== null && row.cost_cache_write !== null;
  const costValues = validCost
    ? {
        input: Number(row.cost_input),
        output: Number(row.cost_output),
        cacheRead: Number(row.cost_cache_read),
        cacheWrite: Number(row.cost_cache_write),
        total: Number(row.cost_total),
      }
    : undefined;
  return {
    eventId: row.event_id,
    namespace: row.namespace,
    userId: row.user_id,
    identitySource: row.identity_source,
    sourceId: row.source_id,
    sessionId: row.session_id,
    entryId: row.entry_id,
    operationKind: row.operation_kind,
    usageKind: row.usage_kind,
    eventTimeMs: Number(row.event_time_ms),
    observedAtMs: Number(row.observed_at_ms),
    timeSource: row.time_source,
    cwd: row.cwd,
    repositoryKey: row.repository_key,
    repositoryLabel: row.repository_label,
    repositorySource: row.repository_source,
    provider: row.provider,
    requestedModel: row.requested_model,
    responseModel: row.response_model,
    modelGroup: row.model_group,
    thinkingLevel: row.thinking_level,
    providerThinkingLevel: row.provider_thinking_level,
    outcome: row.outcome,
    usage: {
      input: row.input_tokens,
      output: row.output_tokens,
      cacheRead: row.cache_read_tokens,
      cacheWrite: row.cache_write_tokens,
      ...(row.reasoning_tokens === null ? {} : { reasoning: row.reasoning_tokens }),
      ...(row.cache_write_1h_tokens === null ? {} : { cacheWrite1h: row.cache_write_1h_tokens }),
    },
    usageValid: row.usage_valid === 1,
    ...(costValues ? { cost: costValues } : {}),
    costValid: validCost,
    requestCount: row.request_count === 1 ? 1 : 0,
  };
}

function placeholders(count: number): string {
  return new Array(count).fill("?").join(",");
}

function tableExists(db: DatabaseSync, name: string): boolean {
  return db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined;
}

function schemaVersion(db: DatabaseSync): string | null {
  if (!tableExists(db, "pi_stats_meta")) return null;
  const row = db.prepare("SELECT value FROM pi_stats_meta WHERE key = ?").get("schema_version") as { value: unknown } | undefined;
  return typeof row?.value === "string" ? row.value : "";
}

function hasCurrentShape(db: DatabaseSync): boolean {
  if (!tableExists(db, "pi_stats_events")) return false;
  const columnRows = db.prepare("PRAGMA table_info(pi_stats_events)").all() as Array<{ name: string }>;
  const columns = new Set(columnRows.map((row) => row.name));
  if (columns.size !== EXPECTED_COLUMNS.length || !EXPECTED_COLUMNS.every((column) => columns.has(column))) return false;
  const indexRows = db.prepare("PRAGMA index_list(pi_stats_events)").all() as Array<{ name: string; unique: number }>;
  for (const expected of EXPECTED_INDEXES) {
    const index = indexRows.find((row) => row.name === expected.name);
    if (!index || index.unique !== (expected.unique ? 1 : 0)) return false;
  }
  return true;
}

export function createSqliteStore(config: Extract<ResolvedStorageConfig, { kind: "sqlite" }>): UsageStore {
  let db: DatabaseSync | undefined;
  let initPromise: Promise<void> | undefined;

  const database = (): DatabaseSync => {
    if (!db) throw new Error("not initialized");
    return db;
  };

  return {
    kind: "sqlite",
    initialize(): Promise<void> {
      initPromise ??= (async () => {
        await mkdir(dirname(config.path), { recursive: true });
        db = new DatabaseSync(config.path);
        const version = schemaVersion(db);
        if (version === null) {
          if (tableExists(db, "pi_stats_events") && !hasCurrentShape(db)) throw new StatisticsSchemaError();
          db.exec(DDL);
          db.prepare("INSERT INTO pi_stats_meta(key, value) VALUES (?, ?)").run("schema_version", SCHEMA_VERSION);
        } else if (version === SCHEMA_VERSION) {
          db.exec(DDL);
        } else if (version === "1") {
          if (!hasCurrentShape(db)) throw new StatisticsSchemaError();
          db.prepare("UPDATE pi_stats_meta SET value = ? WHERE key = ? AND value = ?")
            .run(SCHEMA_VERSION, "schema_version", "1");
          db.exec(DDL);
        } else {
          throw new StatisticsSchemaError();
        }
        if (schemaVersion(db) !== SCHEMA_VERSION) throw new StatisticsSchemaError();
      })();
      return initPromise;
    },
    async record(event): Promise<RecordResult> {
      try {
        await this.initialize();
        const cost = event.cost;
        const result = database().prepare(INSERT).run(
          event.eventId,
          event.namespace,
          event.userId,
          event.identitySource,
          event.sourceId,
          event.sessionId,
          event.entryId,
          event.operationKind,
          event.usageKind ?? "",
          event.eventTimeMs,
          event.observedAtMs,
          event.timeSource,
          event.cwd,
          event.repositoryKey,
          event.repositoryLabel,
          event.repositorySource,
          event.provider,
          event.requestedModel,
          event.responseModel,
          event.modelGroup,
          event.thinkingLevel,
          event.providerThinkingLevel,
          event.outcome,
          event.usage.input,
          event.usage.output,
          event.usage.cacheRead,
          event.usage.cacheWrite,
          event.usage.reasoning ?? null,
          event.usage.cacheWrite1h ?? null,
          event.usageValid ? 1 : 0,
          cost?.input ?? null,
          cost?.output ?? null,
          cost?.cacheRead ?? null,
          cost?.cacheWrite ?? null,
          cost?.total ?? null,
          event.costValid ? 1 : 0,
          event.requestCount,
        );
        return { ok: true, inserted: Number(result.changes) > 0 };
      } catch {
        return { ok: false, reason: "write" };
      }
    },
    async select(query): Promise<UsageEvent[]> {
      try {
        await this.initialize();
        const conditions: string[] = [];
        const params: Array<string | number | null> = [];
        const namespaces = query.scope.namespaces;
        const users = query.scope.userIds;
        if (namespaces.length === 0) return [];
        conditions.push(`namespace IN (${placeholders(namespaces.length)})`);
        params.push(...namespaces);
        if (users.length > 0) {
          conditions.push(`user_id IN (${placeholders(users.length)})`);
          params.push(...users);
        }
        conditions.push("event_time_ms >= ?", "event_time_ms < ?");
        params.push(query.time.fromMs, query.time.toMs);
        const filters = query.filters ?? {};
        const columnFilters: Array<[string, string | undefined]> = [
          ["user_id", filters.userId],
          ["repository_key", filters.repositoryKey],
          ["provider", filters.provider],
          ["model_group", filters.modelGroup],
          ["thinking_level", filters.thinkingLevel],
        ];
        for (const [column, value] of columnFilters) {
          if (value !== undefined) {
            conditions.push(`${column} = ?`);
            params.push(value);
          }
        }
        const rows = database()
          .prepare(`SELECT ${COLUMNS} FROM pi_stats_events WHERE ${conditions.join(" AND ")} ORDER BY event_time_ms ASC`)
          .all(...params) as unknown as RawRow[];
        return rows.map(toEvent);
      } catch (error) {
        if (error instanceof StatisticsRuntimeError) throw error;
        throw new StatisticsRuntimeError("query-unavailable", "statistics query is unavailable");
      }
    },
    async close(): Promise<void> {
      const current = db;
      db = undefined;
      initPromise = undefined;
      current?.close();
    },
  };
}

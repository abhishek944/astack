import { Pool } from "pg";
import { assertResolvedStorageConfig } from "./config.js";
import { StatisticsRuntimeError, StatisticsSchemaError } from "./errors.js";
import type { UsageStore } from "./store.js";
import type { RecordFailureReason, RecordResult, ResolvedStorageConfig, UsageEvent } from "./types.js";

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
  event_time_ms BIGINT NOT NULL,
  observed_at_ms BIGINT NOT NULL,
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
  input_tokens DOUBLE PRECISION NOT NULL,
  output_tokens DOUBLE PRECISION NOT NULL,
  cache_read_tokens DOUBLE PRECISION NOT NULL,
  cache_write_tokens DOUBLE PRECISION NOT NULL,
  reasoning_tokens DOUBLE PRECISION,
  cache_write_1h_tokens DOUBLE PRECISION,
  usage_valid BOOLEAN NOT NULL,
  cost_input DOUBLE PRECISION,
  cost_output DOUBLE PRECISION,
  cost_cache_read DOUBLE PRECISION,
  cost_cache_write DOUBLE PRECISION,
  cost_total DOUBLE PRECISION,
  cost_valid BOOLEAN NOT NULL,
  request_count INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS pi_stats_events_identity
  ON pi_stats_events(namespace, source_id, user_id, identity_source, session_id, entry_id);
CREATE INDEX IF NOT EXISTS pi_stats_events_scope_time
  ON pi_stats_events(namespace, user_id, event_time_ms);
CREATE INDEX IF NOT EXISTS pi_stats_events_dimensions
  ON pi_stats_events(repository_key, model_group, provider, thinking_level);
INSERT INTO pi_stats_meta(key, value) VALUES ('schema_version', '${SCHEMA_VERSION}')
  ON CONFLICT(key) DO NOTHING;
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
  $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17,
  $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32,
  $33, $34, $35, $36, $37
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

interface RawRow {
  [key: string]: unknown;
}

export type HostPostgresRow = Record<string, unknown>;

export interface HostPostgresQueryResult {
  readonly rows: readonly HostPostgresRow[];
  readonly rowCount?: number | null;
}

/**
 * Narrow seam for a trusted host that already owns a protected PostgreSQL
 * connection. The host supplies query execution only; the package keeps the
 * schema, normalization, failure classification and event contract here.
 */
export type HostPostgresQuery = (
  text: string,
  values?: readonly unknown[],
) => Promise<HostPostgresQueryResult>;

interface SqlBackend {
  query(
    text: string,
    values?: readonly unknown[],
  ): Promise<{ rows: readonly RawRow[]; rowCount: number | null }>;
  close(): Promise<void>;
}

function toEvent(row: RawRow): UsageEvent {
  const validCost = row.cost_valid === true &&
    typeof row.cost_total === "number" && typeof row.cost_input === "number" &&
    typeof row.cost_output === "number" && typeof row.cost_cache_read === "number" &&
    typeof row.cost_cache_write === "number";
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
    eventId: String(row.event_id),
    namespace: String(row.namespace),
    userId: String(row.user_id),
    identitySource: row.identity_source as UsageEvent["identitySource"],
    sourceId: String(row.source_id),
    sessionId: String(row.session_id),
    entryId: String(row.entry_id),
    operationKind: row.operation_kind as UsageEvent["operationKind"],
    usageKind: String(row.usage_kind ?? ""),
    eventTimeMs: Number(row.event_time_ms),
    observedAtMs: Number(row.observed_at_ms),
    timeSource: row.time_source as UsageEvent["timeSource"],
    cwd: String(row.cwd),
    repositoryKey: String(row.repository_key),
    repositoryLabel: String(row.repository_label),
    repositorySource: row.repository_source as UsageEvent["repositorySource"],
    provider: String(row.provider),
    requestedModel: String(row.requested_model),
    responseModel: String(row.response_model),
    modelGroup: String(row.model_group),
    thinkingLevel: String(row.thinking_level),
    providerThinkingLevel: String(row.provider_thinking_level),
    outcome: String(row.outcome),
    usage: {
      input: Number(row.input_tokens),
      output: Number(row.output_tokens),
      cacheRead: Number(row.cache_read_tokens),
      cacheWrite: Number(row.cache_write_tokens),
      ...(typeof row.reasoning_tokens === "number" ? { reasoning: row.reasoning_tokens } : {}),
      ...(typeof row.cache_write_1h_tokens === "number" ? { cacheWrite1h: row.cache_write_1h_tokens } : {}),
    },
    usageValid: row.usage_valid === true,
    ...(costValues ? { cost: costValues } : {}),
    costValid: validCost,
    requestCount: Number(row.request_count) === 1 ? 1 : 0,
  };
}

function failureReason(error: unknown): RecordFailureReason {
  if (error instanceof StatisticsSchemaError) return "schema";
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  if (code.startsWith("28")) return "permission";
  if (code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "ETIMEDOUT" || code.startsWith("08")) return "transport";
  return "write";
}

function createSqlStore(backend: SqlBackend): UsageStore {
  let initPromise: Promise<void> | undefined;

  return {
    kind: "postgres",
    initialize(): Promise<void> {
      initPromise ??= (async () => {
        await backend.query(DDL);
        const result = await backend.query(
          "SELECT value FROM pi_stats_meta WHERE key = 'schema_version'",
        );
        if (result.rows[0]?.value !== SCHEMA_VERSION) throw new StatisticsSchemaError();
      })();
      return initPromise;
    },
    async record(event): Promise<RecordResult> {
      try {
        await this.initialize();
        const cost = event.cost;
        const result = await backend.query(INSERT, [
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
          event.usageValid,
          cost?.input ?? null,
          cost?.output ?? null,
          cost?.cacheRead ?? null,
          cost?.cacheWrite ?? null,
          cost?.total ?? null,
          event.costValid,
          event.requestCount,
        ]);
        return { ok: true, inserted: (result.rowCount ?? 0) > 0 };
      } catch (error) {
        return { ok: false, reason: failureReason(error) };
      }
    },
    async select(query): Promise<UsageEvent[]> {
      try {
        await this.initialize();
        const conditions: string[] = [];
        const params: unknown[] = [];
        const pushList = (column: string, values: string[]): void => {
          const start = params.length + 1;
          params.push(...values);
          conditions.push(`${column} IN (${values.map((_, index) => `$${start + index}`).join(",")})`);
        };
        if (query.scope.namespaces.length === 0) return [];
        pushList("namespace", query.scope.namespaces);
        if (query.scope.userIds.length > 0) pushList("user_id", query.scope.userIds);
        conditions.push(`event_time_ms >= $${params.length + 1}`, `event_time_ms < $${params.length + 2}`);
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
            params.push(value);
            conditions.push(`${column} = $${params.length}`);
          }
        }
        const result = await backend.query(
          `SELECT ${COLUMNS} FROM pi_stats_events WHERE ${conditions.join(" AND ")} ORDER BY event_time_ms ASC`,
          params,
        );
        return result.rows.map(toEvent);
      } catch (error) {
        if (error instanceof StatisticsRuntimeError) throw error;
        throw new StatisticsRuntimeError("query-unavailable", "statistics query is unavailable");
      }
    },
    async close(): Promise<void> {
      initPromise = undefined;
      await backend.close();
    },
  };
}

export function createPostgresStore(
  config: Extract<ResolvedStorageConfig, { kind: "postgres" }>,
): UsageStore {
  assertResolvedStorageConfig(config);
  const pool = new Pool({
    host: config.host,
    ...(config.port === undefined ? {} : { port: config.port }),
    ...(config.database === undefined ? {} : { database: config.database }),
    ...(config.user === undefined ? {} : { user: config.user }),
    ...(config.password === undefined ? {} : { password: config.password }),
    ssl: config.ssl,
  });
  // Idle client errors are reported on this channel instead of the query
  // promise. Swallow them after the fixed write/query result so an async pool
  // event cannot crash the host or leak driver details.
  pool.on("error", () => undefined);

  return createSqlStore({
    query: async (text: string, values?: readonly unknown[]) => {
      const result =
        values === undefined
          ? await pool.query<RawRow>(text)
          : await pool.query<RawRow>(text, [...values]);
      return { rows: result.rows, rowCount: result.rowCount ?? null };
    },
    close: () => pool.end(),
  });
}

/**
 * Creates a recording store over a host-owned query boundary. The host must
 * supply an already protected connection; this factory never parses a URL,
 * reads credentials or weakens TLS. The host retains pool ownership.
 */
export function createHostPostgresStore(query: HostPostgresQuery): UsageStore {
  return createSqlStore({
    query: async (text: string, values?: readonly unknown[]) => {
      const result = await query(text, values);
      return {
        rows: result.rows.map((row) => ({ ...row })),
        rowCount: result.rowCount ?? null,
      };
    },
    close: async () => undefined,
  });
}

import type { UsageStore } from "./store.js";
import type { ResolvedStorageConfig } from "./types.js";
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
export type HostPostgresQuery = (text: string, values?: readonly unknown[]) => Promise<HostPostgresQueryResult>;
export declare function createPostgresStore(config: Extract<ResolvedStorageConfig, {
    kind: "postgres";
}>): UsageStore;
/**
 * Creates a recording store over a host-owned query boundary. The host must
 * supply an already protected connection; this factory never parses a URL,
 * reads credentials or weakens TLS. The host retains pool ownership.
 */
export declare function createHostPostgresStore(query: HostPostgresQuery): UsageStore;

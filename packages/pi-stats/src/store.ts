import { assertResolvedStorageConfig } from "./config.js";
import { createPostgresStore } from "./postgres-store.js";
import { createSqliteStore } from "./sqlite-store.js";
import type { RecordResult, ReportQuery, ResolvedStorageConfig, UsageEvent } from "./types.js";

export interface UsageStore {
  readonly kind: ResolvedStorageConfig["kind"];
  initialize(): Promise<void>;
  record(event: UsageEvent): Promise<RecordResult>;
  select(query: ReportQuery): Promise<UsageEvent[]>;
  close(): Promise<void>;
}

export function createUsageStore(config: ResolvedStorageConfig): UsageStore {
  assertResolvedStorageConfig(config);
  return config.kind === "sqlite" ? createSqliteStore(config) : createPostgresStore(config);
}

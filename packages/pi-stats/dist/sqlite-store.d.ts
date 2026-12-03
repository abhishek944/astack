import type { UsageStore } from "./store.js";
import type { ResolvedStorageConfig } from "./types.js";
export declare function createSqliteStore(config: Extract<ResolvedStorageConfig, {
    kind: "sqlite";
}>): UsageStore;

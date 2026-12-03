import { assertResolvedStorageConfig } from "./config.js";
import { createPostgresStore } from "./postgres-store.js";
import { createSqliteStore } from "./sqlite-store.js";
export function createUsageStore(config) {
    assertResolvedStorageConfig(config);
    return config.kind === "sqlite" ? createSqliteStore(config) : createPostgresStore(config);
}

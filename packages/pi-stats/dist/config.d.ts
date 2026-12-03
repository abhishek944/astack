import type { RecordFailureReason, ResolvedStorageConfig, StatisticsOptions, StorageConfig } from "./types.js";
export declare class StatisticsConfigError extends Error {
    readonly reason: RecordFailureReason;
    constructor(reason: RecordFailureReason, message: string);
}
export declare function assertResolvedStorageConfig(config: ResolvedStorageConfig): void;
export declare function resolveStorage(explicit: StorageConfig | undefined, env?: Record<string, string | undefined>, agentDir?: string): ResolvedStorageConfig;
export declare function isStatisticsEnabled(options: StatisticsOptions, env?: NodeJS.ProcessEnv): boolean;

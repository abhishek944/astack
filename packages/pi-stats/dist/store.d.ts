import type { RecordResult, ReportQuery, ResolvedStorageConfig, UsageEvent } from "./types.js";
export interface UsageStore {
    readonly kind: ResolvedStorageConfig["kind"];
    initialize(): Promise<void>;
    record(event: UsageEvent): Promise<RecordResult>;
    select(query: ReportQuery): Promise<UsageEvent[]>;
    close(): Promise<void>;
}
export declare function createUsageStore(config: ResolvedStorageConfig): UsageStore;

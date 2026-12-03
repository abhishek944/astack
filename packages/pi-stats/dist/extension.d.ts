import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import type { ReportQuery, ReportResult, StatisticsContext, StatisticsOptions, UsageEvent } from "./types.js";
export interface UsageStatistics {
    readonly enabled: boolean;
    extension(context?: StatisticsContext): ExtensionFactory;
    recordFreshEntries(entries: readonly unknown[], context: StatisticsContext): Promise<number>;
    report(query: ReportQuery): Promise<ReportResult>;
    flush(): Promise<void>;
    dispose(): Promise<void>;
}
export declare function createUsageStatistics(options?: StatisticsOptions): Promise<UsageStatistics>;
/** Default standalone Pi extension. It resolves local identity and storage once per process. */
export default function piStatsExtension(pi: ExtensionAPI): Promise<void>;
export type { UsageEvent };

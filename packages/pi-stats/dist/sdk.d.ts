import type { UsageStatistics } from "./extension.js";
import type { StatisticsContext } from "./types.js";
interface SubscribableSession {
    subscribe(listener: (event: unknown) => void): () => void;
}
/**
 * Binds a generic SDK host session to the shared statistics instance.
 *
 * The host owns identity verification and passes immutable context. The SDK's
 * `entry_appended` event is the supported path for assistant entries, tool
 * results, summaries and idle cache-warming usage; no historical files are read.
 */
export declare function bindAgentSession(stats: UsageStatistics, session: SubscribableSession, context: StatisticsContext): () => void;
export {};

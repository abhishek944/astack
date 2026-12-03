import type { UsageStatistics } from "./extension.js";
import { normalizeContext } from "./identity.js";
import { normalizeEntry } from "./normalize.js";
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
export function bindAgentSession(
  stats: UsageStatistics,
  session: SubscribableSession,
  context: StatisticsContext,
): () => void {
  const validatedContext = normalizeContext(context);
  return session.subscribe((event) => {
    if (typeof event !== "object" || event === null) return;
    const candidate = event as { type?: unknown; entry?: unknown };
    if (candidate.type !== "entry_appended" || candidate.entry === undefined) return;
    if (!normalizeEntry(candidate.entry, validatedContext)) return;
    void stats
      .recordFreshEntries([candidate.entry], validatedContext)
      .catch(() => undefined);
  });
}

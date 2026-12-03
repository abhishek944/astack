import { normalizeContext } from "./identity.js";
import { normalizeEntry } from "./normalize.js";
/**
 * Binds a generic SDK host session to the shared statistics instance.
 *
 * The host owns identity verification and passes immutable context. The SDK's
 * `entry_appended` event is the supported path for assistant entries, tool
 * results, summaries and idle cache-warming usage; no historical files are read.
 */
export function bindAgentSession(stats, session, context) {
    const validatedContext = normalizeContext(context);
    return session.subscribe((event) => {
        if (typeof event !== "object" || event === null)
            return;
        const candidate = event;
        if (candidate.type !== "entry_appended" || candidate.entry === undefined)
            return;
        if (!normalizeEntry(candidate.entry, validatedContext))
            return;
        void stats
            .recordFreshEntries([candidate.entry], validatedContext)
            .catch(() => undefined);
    });
}

import type { StatisticsContext } from "./types.js";
/** Resolves a stable, explicitly local identity. It never authenticates anyone. */
export declare function resolveLocalIdentity(env?: Record<string, string | undefined>, agentDir?: string): Promise<{
    context: StatisticsContext;
    persisted: boolean;
}>;
export declare function normalizeContext(context: StatisticsContext): StatisticsContext;
export declare function mergeContext(base: StatisticsContext | undefined, override: StatisticsContext | undefined): StatisticsContext | undefined;

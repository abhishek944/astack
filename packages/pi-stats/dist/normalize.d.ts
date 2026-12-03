import type { StatisticsContext, UsageEvent } from "./types.js";
/**
 * Converts a fresh Pi session entry into one metadata-only statistics event.
 * Content, tool arguments, summaries, prompts and raw errors are never read.
 */
export declare function normalizeEntry(entry: unknown, context: StatisticsContext): UsageEvent | undefined;

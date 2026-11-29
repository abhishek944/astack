import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
/**
 * Emit one bounded reflection message immediately after a TodoUpdate transition.
 * Deduplication is per task and transition kind for each accepted main user run.
 */
export declare function registerTaskReflection(pi: ExtensionAPI): void;

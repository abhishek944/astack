import { type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { TaskState } from "./state.js";
export interface TimingInspection {
    reportPath: string;
    timing: "placeholder" | "measured";
    workerSessionId: string | null;
}
/**
 * Validate an existing timing report for a delegated assignment. Legacy reports may
 * contain a placeholder; new assignments register the expected path in task state
 * and create no report until the worker exports measured effort.
 */
export declare function inspectTimingReport(ctx: ExtensionContext, taskDir: string, workId: string, taskId: string, reportPath: string, reportRoot?: string): Promise<TimingInspection>;
export declare function createTimingReport(ctx: ExtensionContext, taskDir: string, workId: string, taskId: string, reportRoot?: string): Promise<string>;
export declare function registerDelegatedTimeTools(pi: ExtensionAPI, state: TaskState): void;

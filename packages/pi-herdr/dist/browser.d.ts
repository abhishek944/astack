import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
export type AgentBrowserMode = "isolated" | "running";
export interface AgentBrowserSelection {
    mode: AgentBrowserMode;
}
export interface BrowserDescriptor {
    mode: AgentBrowserMode;
    status: "ready" | "partial" | "reused" | "cleaned";
    headless?: boolean;
    serverName?: string;
    serverNames?: string[];
    manifestPath?: string;
    relayPort?: number;
    relayInstanceId?: string;
    ambiguity?: boolean;
}
interface PreparedBrowser {
    descriptor: BrowserDescriptor;
    assignmentNote: string;
    workerArgs: string[];
}
export declare function prepareBrowserMode(input: {
    pi: ExtensionAPI;
    cwd: string;
    sessionId: string;
    workId: string;
    taskId: string;
    taskDir: string;
    mode?: AgentBrowserMode;
    signal?: AbortSignal;
}): Promise<PreparedBrowser>;
export declare function recordBrowserTerminal(taskDir: string, terminalId: string): Promise<void>;
export declare function resumeBrowserDescriptor(taskDir: string): Promise<BrowserDescriptor | undefined>;
export declare function cleanupBrowserForTask(cwd: string, taskDir: string, expectedTerminalId?: string): Promise<BrowserDescriptor | undefined>;
export declare function cleanupBrowser(cwd: string, manifestPathInput: string, expectedTerminalId?: string): Promise<BrowserDescriptor>;
export {};

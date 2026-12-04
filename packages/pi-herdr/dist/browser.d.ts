import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
export type AgentBrowserMode = "isolated" | "running";
export interface AgentBrowserSelection {
    mode: AgentBrowserMode;
}
export interface BrowserDescriptor {
    mode: AgentBrowserMode;
    status: "ready" | "partial" | "reused" | "cleaned";
    serverName?: string;
    serverNames?: string[];
    manifestPath?: string;
    profileDir?: string;
    runtimeDir?: string;
    browserPid?: number;
    cdpUrl?: string;
    foreground?: boolean;
    ambiguity?: boolean;
}
interface PreparedBrowser {
    descriptor: BrowserDescriptor;
    assignmentNote: string;
    workerArgs: string[];
}
export declare function activateIsolatedBrowser(taskDir: string, pid: number, cwd: string, signal?: AbortSignal): Promise<void>;
export declare function prepareBrowserMode(input: {
    pi: ExtensionAPI;
    cwd: string;
    sessionId: string;
    workId: string;
    taskId: string;
    taskDir: string;
    mode?: AgentBrowserMode;
    foreground?: boolean;
    signal?: AbortSignal;
}): Promise<PreparedBrowser>;
export declare function recordBrowserTerminal(taskDir: string, terminalId: string): Promise<void>;
export declare function resumeBrowserDescriptor(taskDir: string): Promise<BrowserDescriptor | undefined>;
export declare function cleanupBrowserForTask(taskDir: string, expectedTerminalId?: string): Promise<BrowserDescriptor | undefined>;
export declare function cleanupBrowser(manifestPathInput: string, expectedTerminalId?: string): Promise<BrowserDescriptor>;
export {};

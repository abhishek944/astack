export interface WorktreeService {
    name: string;
    url: string;
    port: number;
    health: "unknown" | "healthy" | "unhealthy";
    createdAt: number;
    updatedAt: number;
}
export interface WorktreeMetadata {
    version: 1;
    sessionId: string;
    name: string;
    path: string;
    branch: string;
    baseBranch: string;
    status: "creating" | "active" | "idle" | "error" | "unknown";
    taskIds: string[];
    owner: {
        sessionId: string;
        workId: string;
        taskId: string;
    } | null;
    services: WorktreeService[];
    createdAt: number;
    updatedAt: number;
}
export declare function validateWorktreeMetadata(value: unknown, sessionId: string, name: string): asserts value is WorktreeMetadata;
export declare function worktreeMetadataPath(sessionId: string, name: string): string;
export declare function readWorktreeMetadata(sessionId: string, name: string): WorktreeMetadata | undefined;
/** Atomic replacement. The caller serializes updates for the owning session. */
export declare function writeWorktreeMetadata(metadata: WorktreeMetadata): void;

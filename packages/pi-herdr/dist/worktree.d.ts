export interface WorktreeLease {
    name: string;
    path: string;
    branch: string;
    baseBranch: string;
    lockDir: string;
    token: string;
}
/**
 * Provision one detached checkout and exclusively reserve it for a source writer.
 * A crash leaves a conservative lock, rather than risking two writers. The caller
 * must release only after it has verified that its worker is no longer running.
 */
export declare function acquireWorktree(input: {
    cwd: string;
    name: string;
    signal?: AbortSignal;
}): Promise<WorktreeLease>;
/** Release only the exact reservation returned by acquireWorktree. */
export declare function releaseWorktree(lease: Pick<WorktreeLease, "lockDir" | "token" | "path">, options?: {
    allowMissing?: boolean;
}): Promise<void>;

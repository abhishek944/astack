/** Register a newly created scheduler checkout without asserting worker liveness. */
export declare function registerWorktree(input: {
    sessionId: string;
    path: string;
    branch: string;
    baseBranch: string;
}): Promise<void>;

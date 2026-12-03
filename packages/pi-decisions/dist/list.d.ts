type Status = "pending" | "expired" | "answered" | "failed" | "invalid" | "withdrawn";
interface Summary {
    questionId: string;
    sessionId: string;
    cwd: string;
    title: string;
    prompt: string;
    mode: string;
    status: Status;
    taskIds?: string[];
    withdrawnReason?: string;
    url: string | null;
    link: "live" | "expired";
    createdAt: string;
    updatedAt: string;
    answer: {
        selectedLabels: string[];
        response: string;
        timestamp: string;
    } | null;
}
export declare function listDecisions(cwd: string): Promise<Summary[]>;
export {};

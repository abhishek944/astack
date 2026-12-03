/** Public contracts for the generic Pi statistics package. */
import type { UsageStore } from "./store.js";
export type StorageConfig = {
    kind: "sqlite";
    path: string;
} | {
    kind: "postgres";
    connectionUrl: string;
};
/** Explicit driver options after the trusted private URL has been parsed once. */
export type ResolvedStorageConfig = {
    kind: "sqlite";
    path: string;
} | {
    kind: "postgres";
    host: string;
    port?: number;
    database?: string;
    user?: string;
    password?: string;
    ssl: false | {
        rejectUnauthorized: true;
    };
};
export type IdentitySource = "host" | "configured-local" | "persistent-local" | "service";
/** Immutable attribution bound to one Pi session/run. */
export interface StatisticsContext {
    userId: string;
    identitySource: IdentitySource;
    namespace: string;
    /** Source installation/service label. Never an OS username or Git author. */
    sourceId: string;
    sessionId?: string;
    cwd?: string;
    repositoryKey?: string;
    repositoryLabel?: string;
    repositorySource?: "git" | "cwd";
}
export interface UsageValues {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    reasoning?: number;
    cacheWrite1h?: number;
}
export interface CostValues {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    total: number;
}
export type OperationKind = "assistant_response" | "tool_result_usage" | "summary_usage" | "generic_usage";
export interface UsageEvent {
    eventId: string;
    namespace: string;
    userId: string;
    identitySource: IdentitySource;
    sourceId: string;
    sessionId: string;
    entryId: string;
    operationKind: OperationKind;
    usageKind?: string;
    eventTimeMs: number;
    observedAtMs: number;
    timeSource: "event" | "observed";
    cwd: string;
    repositoryKey: string;
    repositoryLabel: string;
    repositorySource: "git" | "cwd";
    provider: string;
    requestedModel: string;
    responseModel: string;
    modelGroup: string;
    thinkingLevel: string;
    providerThinkingLevel: string;
    outcome: string;
    usage: UsageValues;
    usageValid: boolean;
    cost?: CostValues;
    costValid: boolean;
    requestCount: 0 | 1;
}
export type RecordResult = {
    ok: true;
    inserted: boolean;
} | {
    ok: false;
    reason: RecordFailureReason;
};
export type RecordFailureReason = "configuration" | "schema" | "permission" | "transport" | "write" | "cancelled";
export type DiagnosticCode = "config" | "schema" | "write" | "query" | "lifecycle" | "capture";
export interface Diagnostic {
    code: DiagnosticCode;
    message: string;
}
export interface StatisticsOptions {
    enabled?: boolean;
    storage?: StorageConfig;
    /**
     * Host-owned store for trusted hosts that already control a protected database
     * boundary. The package does not parse credentials, choose a transport or
     * validate this connection; the host owns all three. URL-based `storage`
     * still goes through `assertResolvedStorageConfig` unchanged.
     */
    store?: UsageStore;
    /** Identity for standalone/library use. Host factories override this per session. */
    context?: Omit<StatisticsContext, "sessionId">;
    onDiagnostic?: (diagnostic: Diagnostic) => void;
}
export type TimePreset = "today" | "yesterday" | "last24h" | "last7d" | "last30d" | "all";
export interface TimeRange {
    preset: TimePreset;
    fromMs: number;
    toMs: number;
    label: string;
    kind: "utc-calendar" | "rolling-duration";
}
export interface AuthorizedScope {
    /** Empty means no authorized namespace; host must supply at least one. */
    namespaces: string[];
    /** Empty means every user inside the authorized namespaces. Hosts that need narrower access supply explicit IDs. */
    userIds: string[];
}
export interface ReportQuery {
    scope: AuthorizedScope;
    time: TimeRange;
    filters?: {
        userId?: string;
        repositoryKey?: string;
        provider?: string;
        modelGroup?: string;
        thinkingLevel?: string;
        /** Half-open absolute interval for a selected time row. */
        fromMs?: number;
        toMs?: number;
    };
}
export interface CostSummary {
    reportedSubtotal: number;
    reportedCount: number;
    totalCount: number;
    coverage: number;
    status: "reported" | "partial" | "unavailable" | "empty";
}
export interface BreakdownRow {
    key: string;
    label: string;
    events: number;
    requests: number;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    totalTokens: number;
    cost: CostSummary;
    users: string[];
    identities: Array<{
        userId: string;
        identitySource: IdentitySource;
    }>;
}
export interface TimeBucket extends BreakdownRow {
    startMs: number;
    endMs: number;
}
export interface ReportResult {
    query: ReportQuery;
    totals: Omit<BreakdownRow, "key" | "label" | "users"> & {
        sessions: number;
        cacheHitRate: number | null;
    };
    byRepository: BreakdownRow[];
    byModel: BreakdownRow[];
    byProvider: BreakdownRow[];
    byThinking: BreakdownRow[];
    byTime: TimeBucket[];
    byUser: BreakdownRow[];
    users: string[];
    identities: Array<{
        userId: string;
        identitySource: IdentitySource;
    }>;
    provenance: {
        scope: AuthorizedScope;
        filterSummary: string[];
        generatedAtMs: number;
        costPolicy: "pi-reported-only";
    };
}

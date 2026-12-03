import type {
  BreakdownRow,
  CostSummary,
  ReportQuery,
  ReportResult,
  TimeBucket,
  UsageEvent,
} from "./types.js";
import { DAY_MS, UNKNOWN, utcDayLabel, utcDayStart } from "./util.js";

function costSummary(events: UsageEvent[]): CostSummary {
  const reported = events.filter((event) => event.costValid && event.cost !== undefined);
  const status: CostSummary["status"] =
    events.length === 0
      ? "empty"
      : reported.length === 0
        ? "unavailable"
        : reported.length === events.length
          ? "reported"
          : "partial";
  return {
    reportedSubtotal: reported.reduce((sum, event) => sum + (event.cost?.total ?? 0), 0),
    reportedCount: reported.length,
    totalCount: events.length,
    coverage: events.length === 0 ? 0 : reported.length / events.length,
    status,
  };
}

function identities(events: UsageEvent[]): Array<{ userId: string; identitySource: UsageEvent["identitySource"] }> {
  const seen = new Set<string>();
  const values: Array<{ userId: string; identitySource: UsageEvent["identitySource"] }> = [];
  for (const event of events) {
    const key = `${event.userId}\u0000${event.identitySource}`;
    if (seen.has(key)) continue;
    seen.add(key);
    values.push({ userId: event.userId, identitySource: event.identitySource });
  }
  return values.sort((a, b) => a.userId.localeCompare(b.userId) || a.identitySource.localeCompare(b.identitySource));
}

function row(key: string, label: string, events: UsageEvent[]): BreakdownRow {
  return {
    key,
    label,
    events: events.length,
    requests: events.reduce((sum, event) => sum + event.requestCount, 0),
    inputTokens: events.reduce((sum, event) => sum + event.usage.input, 0),
    outputTokens: events.reduce((sum, event) => sum + event.usage.output, 0),
    cacheReadTokens: events.reduce((sum, event) => sum + event.usage.cacheRead, 0),
    cacheWriteTokens: events.reduce((sum, event) => sum + event.usage.cacheWrite, 0),
    totalTokens: events.reduce(
      (sum, event) => sum + event.usage.input + event.usage.output + event.usage.cacheRead + event.usage.cacheWrite,
      0,
    ),
    cost: costSummary(events),
    users: [...new Set(events.map((event) => event.userId))].sort((a, b) => a.localeCompare(b)),
    identities: identities(events),
  };
}

function group(
  events: UsageEvent[],
  keyOf: (event: UsageEvent) => string,
  labelOf: (event: UsageEvent, key: string) => string,
): BreakdownRow[] {
  const groups = new Map<string, UsageEvent[]>();
  for (const event of events) {
    const key = keyOf(event) || UNKNOWN;
    const bucket = groups.get(key);
    if (bucket) bucket.push(event);
    else groups.set(key, [event]);
  }
  return [...groups.entries()]
    .map(([key, values]) => row(key, labelOf(values[0] as UsageEvent, key), values))
    .sort((a, b) => b.cost.reportedSubtotal - a.cost.reportedSubtotal || a.label.localeCompare(b.label));
}

export function buildReport(query: ReportQuery, events: UsageEvent[]): ReportResult {
  const filters = query.filters ?? {};
  const filtered = events.filter((event) => {
    if (!query.scope.namespaces.includes(event.namespace)) return false;
    if (query.scope.userIds.length > 0 && !query.scope.userIds.includes(event.userId)) return false;
    if (event.eventTimeMs < query.time.fromMs || event.eventTimeMs >= query.time.toMs) return false;
    if (filters.userId !== undefined && event.userId !== filters.userId) return false;
    if (filters.repositoryKey !== undefined && event.repositoryKey !== filters.repositoryKey) return false;
    if (filters.provider !== undefined && event.provider !== filters.provider) return false;
    if (filters.modelGroup !== undefined && event.modelGroup !== filters.modelGroup) return false;
    if (filters.thinkingLevel !== undefined && event.thinkingLevel !== filters.thinkingLevel) return false;
    if (filters.fromMs !== undefined && event.eventTimeMs < filters.fromMs) return false;
    if (filters.toMs !== undefined && event.eventTimeMs >= filters.toMs) return false;
    return true;
  });

  const totals = row("all", "All", filtered);
  const denominator = totals.inputTokens + totals.cacheReadTokens + totals.cacheWriteTokens;
  const sessions = new Set(filtered.map((event) => event.sessionId)).size;
  const { key: _key, label: _label, users: _users, ...totalsWithoutIdentity } = totals;
  void _key;
  void _label;
  void _users;

  const timeGroups = new Map<number, UsageEvent[]>();
  for (const event of filtered) {
    const start = utcDayStart(event.eventTimeMs);
    const bucket = timeGroups.get(start);
    if (bucket) bucket.push(event);
    else timeGroups.set(start, [event]);
  }
  const byTime: TimeBucket[] = [...timeGroups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([start, values]) => ({
      ...row(utcDayLabel(start), utcDayLabel(start), values),
      startMs: Math.max(start, query.time.fromMs),
      endMs: Math.min(start + DAY_MS, query.time.toMs),
    }));

  return {
    query,
    totals: {
      ...totalsWithoutIdentity,
      sessions,
      cacheHitRate: denominator === 0 ? null : totals.cacheReadTokens / denominator,
    },
    byRepository: group(
      filtered,
      (event) => event.repositoryKey,
      (event, key) => (event.repositoryLabel && event.repositoryLabel !== UNKNOWN ? event.repositoryLabel : key),
    ),
    byModel: group(filtered, (event) => event.modelGroup, (_event, key) => key),
    byProvider: group(filtered, (event) => event.provider, (_event, key) => key),
    byThinking: group(filtered, (event) => event.thinkingLevel, (_event, key) => key),
    byTime,
    byUser: group(filtered, (event) => event.userId, (_event, key) => key),
    users: [...new Set(filtered.map((event) => event.userId))].sort((a, b) => a.localeCompare(b)),
    identities: identities(filtered),
    provenance: {
      scope: query.scope,
      filterSummary: [
        ...(filters.userId ? [`user=${filters.userId}`] : ["users=all accessible"]),
        ...(filters.repositoryKey ? [`repository=${filters.repositoryKey}`] : []),
        ...(filters.provider ? [`provider=${filters.provider}`] : []),
        ...(filters.modelGroup ? [`model=${filters.modelGroup}`] : []),
        ...(filters.thinkingLevel ? [`thinking=${filters.thinkingLevel}`] : []),
      ],
      generatedAtMs: Date.now(),
      costPolicy: "pi-reported-only",
    },
  };
}

import type {
  CostValues,
  OperationKind,
  StatisticsContext,
  UsageEvent,
  UsageValues,
} from "./types.js";
import { clean, makeEventId, UNKNOWN } from "./util.js";

type RawRecord = Record<string, unknown>;

function isObject(value: unknown): value is RawRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function numeric(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function normalizeUsage(value: unknown): { values: UsageValues; valid: boolean } {
  const source = isObject(value) ? value : {};
  const input = numeric(source.input) ?? 0;
  const output = numeric(source.output) ?? 0;
  const cacheRead = numeric(source.cacheRead) ?? 0;
  const cacheWrite = numeric(source.cacheWrite) ?? 0;
  const values: UsageValues = { input, output, cacheRead, cacheWrite };
  const reasoning = numeric(source.reasoning);
  const cacheWrite1h = numeric(source.cacheWrite1h);
  if (reasoning !== undefined) values.reasoning = reasoning;
  if (cacheWrite1h !== undefined) values.cacheWrite1h = cacheWrite1h;
  const valid = ["input", "output", "cacheRead", "cacheWrite"].every(
    (field) => numeric(source[field]) !== undefined,
  );
  return { values, valid };
}

function normalizeCost(value: unknown): { cost?: CostValues; valid: boolean } {
  if (!isObject(value)) return { valid: false };
  const input = numeric(value.input);
  const output = numeric(value.output);
  const cacheRead = numeric(value.cacheRead);
  const cacheWrite = numeric(value.cacheWrite);
  const total = numeric(value.total);
  if (input === undefined || output === undefined || cacheRead === undefined || cacheWrite === undefined || total === undefined) {
    return { valid: false };
  }
  return { cost: { input, output, cacheRead, cacheWrite, total }, valid: true };
}

function parseEntryTime(value: unknown): { eventTimeMs: number; timeSource: "event" | "observed" } {
  const observed = Date.now();
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return { eventTimeMs: parsed, timeSource: "event" };
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return { eventTimeMs: value, timeSource: "event" };
  }
  return { eventTimeMs: observed, timeSource: "observed" };
}

interface Operation {
  kind: OperationKind;
  message?: RawRecord;
  usage?: unknown;
  usageKind?: string;
  provider?: unknown;
  model?: unknown;
  responseModel?: unknown;
  thinkingLevel?: unknown;
  providerThinkingLevel?: unknown;
  outcome?: unknown;
}

function readOperation(entry: RawRecord): Operation | undefined {
  const type = entry.type;
  if (type === "message") {
    const message = isObject(entry.message) ? entry.message : undefined;
    if (!message) return undefined;
    if (message.role === "assistant") {
      return {
        kind: "assistant_response",
        message,
        usage: message.usage,
        provider: message.provider,
        model: message.model,
        responseModel: message.responseModel,
        thinkingLevel: message.thinkingLevel,
        providerThinkingLevel: message.providerThinkingLevel,
        outcome: message.stopReason,
      };
    }
    if (message.role === "toolResult" && message.usage !== undefined && message.usage !== null) {
      return {
        kind: "tool_result_usage",
        message,
        usage: message.usage,
        outcome: message.isError === true ? "error" : "ok",
      };
    }
    return undefined;
  }
  if (type === "usage") {
    return {
      kind: "generic_usage",
      usage: entry.usage,
      usageKind: clean(entry.kind),
      provider: entry.provider,
      model: entry.model,
      outcome: "ok",
    };
  }
  if (type === "compaction" || type === "branch_summary") {
    if (entry.usage === undefined || entry.usage === null) return undefined;
    return { kind: "summary_usage", usage: entry.usage, outcome: "ok" };
  }
  return undefined;
}

/**
 * Converts a fresh Pi session entry into one metadata-only statistics event.
 * Content, tool arguments, summaries, prompts and raw errors are never read.
 */
export function normalizeEntry(entry: unknown, context: StatisticsContext): UsageEvent | undefined {
  if (!isObject(entry)) return undefined;
  const entryId = typeof entry.id === "string" && entry.id.length > 0 ? entry.id : undefined;
  if (!entryId) return undefined;
  const operation = readOperation(entry);
  if (!operation) return undefined;

  const usage = normalizeUsage(operation.usage);
  const cost = normalizeCost(isObject(operation.usage) ? operation.usage.cost : undefined);
  const time = parseEntryTime(entry.timestamp ?? operation.message?.timestamp);
  const requestedModel = clean(operation.model);
  const responseModel = clean(operation.responseModel);
  const observedAtMs = Date.now();
  const sessionId = context.sessionId ?? UNKNOWN;

  return {
    eventId: makeEventId({
      namespace: context.namespace,
      userId: context.userId,
      identitySource: context.identitySource,
      sourceId: context.sourceId,
      sessionId,
      entryId,
    }),
    namespace: context.namespace,
    userId: context.userId,
    identitySource: context.identitySource,
    sourceId: context.sourceId,
    sessionId,
    entryId,
    operationKind: operation.kind,
    ...(operation.usageKind ? { usageKind: operation.usageKind } : {}),
    eventTimeMs: time.eventTimeMs,
    observedAtMs,
    timeSource: time.timeSource,
    cwd: context.cwd ?? UNKNOWN,
    repositoryKey: context.repositoryKey ?? UNKNOWN,
    repositoryLabel: context.repositoryLabel ?? UNKNOWN,
    repositorySource: context.repositorySource ?? (context.repositoryLabel === UNKNOWN ? "cwd" : "git"),
    provider: clean(operation.provider),
    requestedModel,
    responseModel,
    modelGroup: responseModel === UNKNOWN ? requestedModel : responseModel,
    thinkingLevel: clean(operation.thinkingLevel),
    providerThinkingLevel: clean(operation.providerThinkingLevel),
    outcome: clean(operation.outcome),
    usage: usage.values,
    usageValid: usage.valid,
    ...(cost.cost ? { cost: cost.cost } : {}),
    costValid: cost.valid,
    requestCount: operation.kind === "assistant_response" ? 1 : 0,
  };
}

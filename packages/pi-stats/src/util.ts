import type { TimePreset, TimeRange } from "./types.js";

export const UNKNOWN = "unknown";

export const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

export function clean(value: unknown): string {
  return typeof value === "string" && value.length > 0 ? value : UNKNOWN;
}

export function trimmed(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const result = value.trim();
  return result.length > 0 ? result : undefined;
}

export function isDisabled(value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase();
  return normalized === "0" || normalized === "false" || normalized === "no" || normalized === "off";
}

export function makeEventId(input: {
  namespace: string;
  userId: string;
  identitySource: string;
  sourceId: string;
  sessionId: string;
  entryId: string;
}): string {
  return [
    encodeURIComponent(input.namespace),
    encodeURIComponent(input.userId),
    encodeURIComponent(input.identitySource),
    encodeURIComponent(input.sourceId),
    encodeURIComponent(input.sessionId),
    encodeURIComponent(input.entryId),
  ].join("|");
}

export function utcDayStart(ms: number): number {
  const date = new Date(ms);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function resolveTimeRange(preset: TimePreset, now = Date.now()): TimeRange {
  switch (preset) {
    case "today": {
      const fromMs = utcDayStart(now);
      return { preset, fromMs, toMs: fromMs + DAY_MS, label: "Today (UTC)", kind: "utc-calendar" };
    }
    case "yesterday": {
      const toMs = utcDayStart(now);
      return { preset, fromMs: toMs - DAY_MS, toMs, label: "Yesterday (UTC)", kind: "utc-calendar" };
    }
    case "last24h":
      return {
        preset,
        fromMs: now - HOUR_MS * 24,
        toMs: now,
        label: "Last 24 hours",
        kind: "rolling-duration",
      };
    case "last7d":
      return {
        preset,
        fromMs: now - DAY_MS * 7,
        toMs: now,
        label: "Last 7 days",
        kind: "rolling-duration",
      };
    case "last30d":
      return {
        preset,
        fromMs: now - DAY_MS * 30,
        toMs: now,
        label: "Last 30 days",
        kind: "rolling-duration",
      };
    case "all":
      return {
        preset,
        fromMs: 0,
        toMs: Number.MAX_SAFE_INTEGER,
        label: "All recorded usage",
        kind: "utc-calendar",
      };
  }
}

export function parsePreset(value: unknown): TimePreset | undefined {
  const presets: TimePreset[] = ["today", "yesterday", "last24h", "last7d", "last30d", "all"];
  return typeof value === "string" && presets.includes(value as TimePreset) ? (value as TimePreset) : undefined;
}

export function formatMoney(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

export function formatTokens(amount: number): string {
  if (amount >= 1_000_000_000_000 || (amount >= 1_000_000_000 && Number((amount / 1_000_000_000).toFixed(2)) >= 1_000)) return `${(amount / 1_000_000_000_000).toFixed(2)}T`;
  if (amount >= 1_000_000_000 || (amount >= 1_000_000 && Number((amount / 1_000_000).toFixed(2)) >= 1_000)) return `${(amount / 1_000_000_000).toFixed(2)}B`;
  if (amount >= 1_000_000 || (amount >= 1_000 && Number((amount / 1_000).toFixed(1)) >= 1_000)) return `${(amount / 1_000_000).toFixed(2)}M`;
  if (amount >= 1_000) return `${(amount / 1_000).toFixed(1)}K`;
  return String(amount);
}

export function utcDayLabel(startMs: number): string {
  return new Date(startMs).toISOString().slice(0, 10);
}

export function safeDiagnosticMessage(error: unknown): string {
  if (error instanceof Error) return error.name;
  return typeof error === "string" ? "unexpected failure" : "unexpected failure";
}

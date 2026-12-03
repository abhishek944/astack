import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { RecordFailureReason, ResolvedStorageConfig, StatisticsOptions, StorageConfig } from "./types.js";
import { isDisabled, trimmed } from "./util.js";

export class StatisticsConfigError extends Error {
  constructor(
    readonly reason: RecordFailureReason,
    message: string,
  ) {
    super(message);
    this.name = "StatisticsConfigError";
  }
}

const REJECTED_QUERY_KEYS = [
  "uselibpqcompat",
  "sslnegotiation",
  "sslcert",
  "sslkey",
  "sslrootcert",
  "options",
  "passfile",
  "service",
  "channel_binding",
] as const;

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new StatisticsConfigError("configuration", "PostgreSQL connection configuration is invalid");
  }
}

function stripBrackets(host: string): string {
  return host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
}

function isLoopback(host: string): boolean {
  const normalized = host.toLowerCase();
  return normalized === "localhost" || normalized === "127.0.0.1" || normalized === "::1" || normalized === "::";
}

function isSocketPath(host: string): boolean {
  return host.startsWith("/");
}

function normalizePostgres(value: string, env: Record<string, string | undefined>): ResolvedStorageConfig {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new StatisticsConfigError("configuration", "PostgreSQL connection configuration is invalid");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new StatisticsConfigError("configuration", "PostgreSQL connection configuration uses an unsupported scheme");
  }

  for (const key of REJECTED_QUERY_KEYS) {
    if (url.searchParams.has(key)) {
      throw new StatisticsConfigError("configuration", `PostgreSQL query option ${key} is not accepted`);
    }
  }

  const sslMode = trimmed(url.searchParams.get("sslmode") ?? undefined)?.toLowerCase();
  const sslParam = trimmed(url.searchParams.get("ssl") ?? undefined)?.toLowerCase();
  const envSsl = trimmed(env.PI_STATS_PG_SSL)?.toLowerCase();
  if (sslMode && sslMode !== "require" && sslMode !== "verify-full") {
    throw new StatisticsConfigError(
      "configuration",
      "PostgreSQL sslmode must be require or verify-full; verification cannot be disabled or weakened",
    );
  }
  if (sslParam && sslParam !== "true" && sslParam !== "1") {
    throw new StatisticsConfigError("configuration", "PostgreSQL SSL cannot be disabled through the connection URL");
  }
  if (envSsl === "disable") {
    throw new StatisticsConfigError("configuration", "TLS verification cannot be disabled");
  }

  const urlHost = stripBrackets(decode(url.hostname));
  const queryHost = url.searchParams.get("host");
  // Only an empty URL host (or an encoded socket path) may take a socket path
  // from the query string. A named host can never be redirected by ?host=.
  const socketUrl = urlHost === "" || isSocketPath(urlHost);
  const host = socketUrl ? (queryHost ? decode(queryHost) : urlHost) : urlHost;
  if (!host) {
    throw new StatisticsConfigError("configuration", "PostgreSQL host is missing");
  }

  const local = isLoopback(host) || isSocketPath(host);
  const requireTls = !local || sslMode !== undefined || envSsl === "require";
  if (!local && !requireTls) {
    throw new StatisticsConfigError(
      "configuration",
      "remote PostgreSQL requires verified TLS through the driver",
    );
  }

  const portValue = url.port === "" ? undefined : Number(url.port);
  if (portValue !== undefined && (!Number.isInteger(portValue) || portValue <= 0)) {
    throw new StatisticsConfigError("configuration", "PostgreSQL port is invalid");
  }
  const databaseValue = decode(url.pathname.slice(1));
  const userValue = url.username === "" ? undefined : decode(url.username);
  const passwordValue = url.password === "" ? undefined : decode(url.password);

  return {
    kind: "postgres",
    host,
    ...(portValue === undefined ? {} : { port: portValue }),
    ...(databaseValue === "" ? {} : { database: databaseValue }),
    ...(userValue === undefined ? {} : { user: userValue }),
    ...(passwordValue === undefined ? {} : { password: passwordValue }),
    ssl: requireTls ? { rejectUnauthorized: true as const } : false,
  };
}

export function assertResolvedStorageConfig(config: ResolvedStorageConfig): void {
  if (config.kind === "sqlite") {
    if (!trimmed(config.path)) throw new StatisticsConfigError("configuration", "SQLite path is required");
    return;
  }
  if (!trimmed(config.host)) throw new StatisticsConfigError("configuration", "PostgreSQL host is required");
  const local = isLoopback(config.host) || isSocketPath(config.host);
  if (!local && !(typeof config.ssl === "object" && config.ssl.rejectUnauthorized === true)) {
    throw new StatisticsConfigError(
      "configuration",
      "remote PostgreSQL requires verified TLS through the driver",
    );
  }
}

export function resolveStorage(
  explicit: StorageConfig | undefined,
  env: Record<string, string | undefined> = process.env,
  agentDir = getAgentDir(),
): ResolvedStorageConfig {
  if (explicit) {
    if (explicit.kind === "sqlite") {
      const path = trimmed(explicit.path);
      if (!path) throw new StatisticsConfigError("configuration", "SQLite path is required");
      return { kind: "sqlite", path };
    }
    return normalizePostgres(explicit.connectionUrl, env);
  }

  const selected = trimmed(env.PI_STATS_STORAGE)?.toLowerCase();
  const url = trimmed(env.PI_STATS_DATABASE_URL);
  if (selected === "postgres" || (!selected && url)) {
    if (!url) throw new StatisticsConfigError("configuration", "PostgreSQL connection configuration is missing");
    return normalizePostgres(url, env);
  }
  if (selected === "sqlite" || !selected) {
    return {
      kind: "sqlite",
      path: trimmed(env.PI_STATS_SQLITE_PATH) ?? `${agentDir}/pi-stats/usage.sqlite`,
    };
  }
  throw new StatisticsConfigError("configuration", "unsupported statistics storage selection");
}

export function isStatisticsEnabled(options: StatisticsOptions, env = process.env): boolean {
  if (options.enabled === false || isDisabled(env.PI_STATS_ENABLED)) return false;
  return true;
}

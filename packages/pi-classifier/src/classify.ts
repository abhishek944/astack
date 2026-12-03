import { performance } from "node:perf_hooks";
import { resolveApiKey, type CredentialSource } from "./auth.js";
import { configuredDefault, configuredRoutes, resolveModel } from "./config.js";
import { prepareInput, type MemoryImage } from "./inputs.js";
import { choicePolicy, executeChoices } from "./choices.js";
import { classifyWithProvider } from "./providers.js";
import {
  ClassifierError,
  userError,
  type ClassifierComparisonResult,
  type ClassifierResult,
  type ClassifierRoute,
  type ClassifierSettings,
  type ClassifyParams,
  type DecisionInput,
  type PreparedInput,
  type ResolvedModel,
} from "./types.js";
import { validateParams } from "./validation.js";

export type ClassifyOptions = {
  settings: ClassifierSettings;
  cwd: string;
  signal?: AbortSignal;
  /** Credential origin. Desktop keeps the default; the native Durable factory passes "explicit". */
  credentialSource?: CredentialSource;
  /** Trusted programmatic ingress; all bytes still pass normal image validation. */
  memoryImages?: readonly MemoryImage[];
};

function checkCancelled(signal?: AbortSignal): void {
  if (signal?.aborted)
    throw new ClassifierError("aborted", "Classification was cancelled.");
}

function routeKey(route: ResolvedModel): string {
  return JSON.stringify([route.api, route.baseUrl, route.model]);
}

function routePair(route: ResolvedModel): ClassifierRoute {
  return { provider: route.route, model: route.model };
}

async function decideWithRoute(
  prepared: PreparedInput,
  route: ResolvedModel,
  apiKey: string,
  options: ClassifyOptions,
): Promise<ClassifierResult> {
  const result = await executeChoices(
    prepared,
    route,
    choicePolicy(options.settings),
    (questions) =>
      classifyWithProvider(route, { ...prepared, questions }, apiKey, options.signal),
    options.signal,
  );
  if (Buffer.byteLength(JSON.stringify(result, null, 2)) > 40 * 1024)
    throw new ClassifierError(
      "response",
      "Classifier result exceeds the 40 KiB tool output limit. Ask fewer questions.",
    );
  return result;
}

async function classifyOnce(
  input: ClassifyParams,
  route: ResolvedModel,
  options: ClassifyOptions,
): Promise<ClassifierResult> {
  checkCancelled(options.signal);
  const prepared = await prepareInput(input, route, options.cwd, options.signal, options.memoryImages);
  checkCancelled(options.signal);
  const key = resolveApiKey(route, options.credentialSource ?? "pi-store");
  return decideWithRoute(prepared, route, key, options);
}

function permitsFallback(error: unknown): boolean {
  return (
    error instanceof ClassifierError &&
    (error.code === "missing_credentials" ||
      (error.code === "http" && [401, 404, 429].includes(error.httpStatus ?? 0)))
  );
}

/**
 * Shared default-then-configured-fallback orchestration for typed-question requests. Classification
 * and typed extraction both use it so a moved question keeps the same route behavior.
 */
export async function runDecisionRequest(
  input: DecisionInput,
  options: ClassifyOptions,
  execute: (prepared: PreparedInput, route: ResolvedModel, apiKey: string) => Promise<ClassifierResult>,
): Promise<{ result: ClassifierResult; route: ResolvedModel }> {
  const candidates = [
    configuredDefault(options.settings),
    ...configuredRoutes(options.settings, "fallback"),
  ];
  const seen = new Set<string>();
  const attemptedRoutes: ClassifierRoute[] = [];
  let lastError: unknown;
  for (const candidate of candidates) {
    checkCancelled(options.signal);
    const route = resolveModel(options.settings, candidate, options.credentialSource ?? "pi-store");
    const key = routeKey(route);
    if (seen.has(key)) continue;
    seen.add(key);
    attemptedRoutes.push(routePair(route));
    try {
      const prepared = await prepareInput(input, route, options.cwd, options.signal, options.memoryImages);
      checkCancelled(options.signal);
      const apiKey = resolveApiKey(route, options.credentialSource ?? "pi-store");
      const result = await execute(prepared, route, apiKey);
      if (attemptedRoutes.length > 1) result.attemptedRoutes = attemptedRoutes;
      return { result, route };
    } catch (error) {
      checkCancelled(options.signal);
      if (!permitsFallback(error)) throw error;
      lastError = error;
    }
  }
  throw lastError;
}

/** Default plus explicitly configured, selective fallback. Never retries a route. */
export async function classify(
  params: unknown,
  options: ClassifyOptions,
): Promise<ClassifierResult> {
  choicePolicy(options.settings);
  const input = validateParams(params);
  const { result } = await runDecisionRequest(input, options, (prepared, route, apiKey) =>
    decideWithRoute(prepared, route, apiKey, options),
  );
  return result;
}

/** Explicit comparisons only: configured entries, no default substitution or fallback. */
export async function compareClassifiers(
  params: unknown,
  options: ClassifyOptions,
): Promise<ClassifierComparisonResult> {
  choicePolicy(options.settings);
  const input = validateParams(params);
  const candidates = configuredRoutes(options.settings, "compare");
  if (candidates.length === 0)
    throw new ClassifierError(
      "configuration",
      "Set pi-classifier.compare to the provider/model pairs you explicitly want to compare. Each entry may incur a charge.",
    );
  const comparison: ClassifierComparisonResult = {
    results: [],
    cancelled: false,
  };
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (options.signal?.aborted) {
      comparison.cancelled = true;
      break;
    }
    const start = performance.now();
    let selected = candidate;
    try {
      const route = resolveModel(options.settings, candidate, options.credentialSource ?? "pi-store");
      selected = routePair(route);
      const key = routeKey(route);
      if (seen.has(key))
        throw new ClassifierError(
          "configuration",
          "Duplicate comparison endpoint/model was not called again.",
        );
      seen.add(key);
      const result = await classifyOnce(input, route, options);
      comparison.results.push({
        ...selected,
        status: "success",
        result,
        durationMs: performance.now() - start,
      });
    } catch (error) {
      comparison.results.push({
        ...selected,
        status: "error",
        error: {
          code: error instanceof ClassifierError ? error.code : "unexpected",
          message: userError(error),
        },
        durationMs: performance.now() - start,
      });
      if (
        options.signal?.aborted ||
        (error instanceof ClassifierError && error.code === "aborted")
      ) {
        comparison.cancelled = true;
        break;
      }
    }
  }
  return comparison;
}

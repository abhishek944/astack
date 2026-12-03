import { Type } from 'typebox';
import { Value } from 'typebox/value';
import { EmbeddingsError } from './errors.js';
import type { ProviderBatchResult } from './provider-types.js';
import type { EmbeddingSpace } from './schemas.js';

const responseSchema = Type.Object({
  model: Type.Optional(Type.String({ minLength: 1 })),
  data: Type.Array(
    Type.Object({
      index: Type.Integer({ minimum: 0 }),
      embedding: Type.Array(Type.Number()),
    })
  ),
  usage: Type.Object({
    prompt_tokens: Type.Integer({ minimum: 0 }),
  }),
});

const openCodeResponseSchema = Type.Object({
  model: Type.Optional(Type.String({ minLength: 1 })),
  data: Type.Array(
    Type.Object({
      index: Type.Integer({ minimum: 0 }),
      embedding: Type.Array(Type.Number()),
    })
  ),
  usage: Type.Optional(
    Type.Object({
      prompt_tokens: Type.Optional(Type.Integer({ minimum: 0 })),
    })
  ),
});

const cloudflareResponseSchema = Type.Object({
  shape: Type.Optional(Type.Array(Type.Integer({ minimum: 0 }))),
  data: Type.Array(Type.Array(Type.Number())),
  pooling: Type.Optional(Type.Union([Type.Literal('mean'), Type.Literal('cls')])),
});

const geminiEmbeddingResponseSchema = Type.Object({
  embedding: Type.Object({ values: Type.Array(Type.Number()) }),
  usageMetadata: Type.Object({ promptTokenCount: Type.Integer({ minimum: 0 }) }),
});

const vertexEmbeddingResponseSchema = Type.Object({
  ...geminiEmbeddingResponseSchema.properties,
  truncated: Type.Optional(Type.Boolean()),
});

const geminiCountTokensResponseSchema = Type.Object({
  totalTokens: Type.Integer({ minimum: 0 }),
});

/** Exact prepared-prompt count from the model's own tokenizer, used before inference. */
export function parseGeminiCountTokensResponse(response: unknown): number {
  if (!Value.Check(geminiCountTokensResponseSchema, response))
    throw new EmbeddingsError('provider-response-invalid');
  return response.totalTokens;
}

/** Cloudflare REST wraps model output in a standard API envelope; bindings return the raw model output. */
function unwrapCloudflareModelOutput(response: unknown): unknown {
  if (typeof response !== 'object' || response === null || Array.isArray(response))
    throw new EmbeddingsError('provider-response-invalid', { knownUsage: {} });
  const envelope = response as Record<string, unknown>;
  if (
    envelope.success === false ||
    (Array.isArray(envelope.errors) && envelope.errors.length > 0)
  )
    throw new EmbeddingsError('provider-response-invalid', { knownUsage: {} });
  return Object.hasOwn(envelope, 'result') ? envelope.result : envelope;
}

/** Stable, overflow-safe L2 normalization. The identity is recorded in every success outcome. */
export function normalizeVector(vector: readonly number[], dimensions: number): number[] {
  if (vector.length !== dimensions || vector.some((value) => !Number.isFinite(value)))
    throw new EmbeddingsError('vector-invalid');
  const scale = vector.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0);
  if (scale === 0) throw new EmbeddingsError('vector-zero');
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + (value / scale) ** 2, 0));
  return vector.map((value) => value / scale / norm);
}

function dimensionsOf(space: EmbeddingSpace): number {
  if (typeof space.dimensions !== 'number') throw new EmbeddingsError('vector-invalid');
  return space.dimensions;
}

export function parseBatchResponse(args: {
  response: unknown;
  space: EmbeddingSpace;
  expectedModels?: readonly string[];
  expectedPreparedTokens?: number | null;
  preparedInputTokens?: number | null;
}): ProviderBatchResult {
  const prepared = args.preparedInputTokens ?? args.expectedPreparedTokens ?? null;
  if (!Value.Check(responseSchema, args.response))
    throw new EmbeddingsError('provider-response-invalid', {
      knownUsage: { preparedInputTokens: prepared },
    });
  const parsed = args.response;
  const known = (code: 'provider-response-mismatch' | 'vector-invalid' | 'vector-zero'): EmbeddingsError =>
    new EmbeddingsError(code, {
      knownUsage: {
        providerReportedInputTokens: parsed.usage.prompt_tokens,
        preparedInputTokens: prepared,
      },
    });
  const admitted = args.expectedModels ?? [args.space.model];
  if (admitted.length > 0 && (parsed.model === undefined || !admitted.includes(parsed.model)))
    throw known('provider-response-mismatch');
  if (prepared !== null && parsed.usage.prompt_tokens !== prepared)
    throw known('provider-response-mismatch');
  const ordered = [...parsed.data].sort((left, right) => left.index - right.index);
  if (ordered.some((item, index) => item.index !== index))
    throw known('provider-response-mismatch');
  let vectors: number[][];
  try {
    vectors = ordered.map((item) => normalizeVector(item.embedding, dimensionsOf(args.space)));
  } catch (error) {
    if (error instanceof EmbeddingsError)
      throw known(error.code === 'vector-zero' ? 'vector-zero' : 'vector-invalid');
    throw error;
  }
  return {
    vectors,
    usage: {
      providerReportedInputTokens: parsed.usage.prompt_tokens,
      preparedInputTokens: prepared,
      billedTokens: null,
    },
  };
}

/**
 * OpenCode's OpenAI-compatible embeddings response does not publish per-model dimensions, so the
 * dimension is observed from the returned vectors and included in the actual generating space.
 */
export function parseOpenCodeBatchResponse(args: {
  response: unknown;
  expectedModels: readonly string[];
  expectedCount: number;
}): ProviderBatchResult & { readonly dimensions: number } {
  if (!Value.Check(openCodeResponseSchema, args.response))
    throw new EmbeddingsError('provider-response-invalid', { knownUsage: {} });
  const parsed = args.response;
  const providerReportedInputTokens = parsed.usage?.prompt_tokens ?? null;
  const knownUsage = {
    providerReportedInputTokens,
    preparedInputTokens: null,
  };
  const fail = (
    code: 'provider-response-mismatch' | 'vector-invalid' | 'vector-zero'
  ): never => {
    throw new EmbeddingsError(code, { knownUsage });
  };
  if (parsed.model !== undefined && !args.expectedModels.includes(parsed.model))
    fail('provider-response-mismatch');
  const ordered = [...parsed.data].sort((left, right) => left.index - right.index);
  if (ordered.length !== args.expectedCount || ordered.some((item, index) => item.index !== index))
    fail('provider-response-mismatch');
  const first = ordered[0];
  if (first === undefined) throw new EmbeddingsError('provider-response-mismatch', { knownUsage });
  const dimensions = first.embedding.length;
  if (dimensions === 0) fail('vector-invalid');
  let vectors: number[][];
  try {
    vectors = ordered.map((item) => normalizeVector(item.embedding, dimensions));
  } catch (error) {
    if (error instanceof EmbeddingsError)
      fail(error.code === 'vector-zero' ? 'vector-zero' : 'vector-invalid');
    throw error;
  }
  return {
    vectors,
    usage: {
      providerReportedInputTokens,
      preparedInputTokens: null,
      billedTokens: null,
    },
    dimensions,
  };
}

/**
 * Gemini `embedContent` returns one embedding and provider-counted prompt tokens. A vector is accepted
 * only when that response count matches the exact prepared prompt counted before inference; a mismatch
 * or over-limit count fails closed instead of relying on undocumented truncation semantics.
 */
export function parseGeminiEmbeddingResponse(args: {
  response: unknown;
  space: EmbeddingSpace;
  maxInputTokens: number;
  preparedInputTokens: number | null;
}): ProviderBatchResult {
  if (!Value.Check(geminiEmbeddingResponseSchema, args.response))
    throw new EmbeddingsError('provider-response-invalid', {
      knownUsage: { preparedInputTokens: args.preparedInputTokens },
    });
  const parsed = args.response;
  const promptTokens = parsed.usageMetadata.promptTokenCount;
  const knownUsage = {
    providerReportedInputTokens: promptTokens,
    preparedInputTokens: args.preparedInputTokens,
  };
  // Both count checks need an exact preflight count; without one the provider's count is reported
  // as-is and the vector is accepted.
  if (args.preparedInputTokens !== null) {
    if (promptTokens !== args.preparedInputTokens)
      throw new EmbeddingsError('provider-response-mismatch', { knownUsage });
    if (promptTokens > args.maxInputTokens)
      throw new EmbeddingsError('input-too-long', { knownUsage });
  }
  let vector: number[];
  try {
    vector = normalizeVector(parsed.embedding.values, dimensionsOf(args.space));
  } catch (error) {
    if (error instanceof EmbeddingsError)
      throw new EmbeddingsError(error.code === 'vector-zero' ? 'vector-zero' : 'vector-invalid', {
        knownUsage,
      });
    throw error;
  }
  return {
    vectors: [vector],
    usage: {
      providerReportedInputTokens: promptTokens,
      preparedInputTokens: args.preparedInputTokens,
      billedTokens: null,
    },
  };
}

/**
 * Vertex returns a vector plus an optional truncation flag and offers no token counting for embedding
 * models. The prepared text is therefore sent unmeasured: a truncated vector is returned rather than
 * refused, and only a malformed response or an invalid vector fails closed.
 */
export function parseVertexEmbeddingResponse(args: {
  response: unknown;
  space: EmbeddingSpace;
  /** Documented model window, unused while there is no preflight count to compare against. */
  documentedInputWindowTokens: number;
}): ProviderBatchResult {
  if (!Value.Check(vertexEmbeddingResponseSchema, args.response))
    throw new EmbeddingsError('provider-response-invalid', { knownUsage: { preparedInputTokens: null } });
  return parseGeminiEmbeddingResponse({
    response: args.response,
    space: args.space,
    maxInputTokens: args.documentedInputWindowTokens,
    preparedInputTokens: null,
  });
}

/** Cloudflare Workers AI `/ai/run` wraps ordered vectors without usage in the REST API envelope. */
export function parseCloudflareBatchResponse(args: {
  response: unknown;
  space: EmbeddingSpace;
  expectedCount: number;
}): ProviderBatchResult {
  const output = unwrapCloudflareModelOutput(args.response);
  if (!Value.Check(cloudflareResponseSchema, output))
    throw new EmbeddingsError('provider-response-invalid', { knownUsage: {} });
  const parsed = output;
  if (parsed.data.length !== args.expectedCount)
    throw new EmbeddingsError('provider-response-mismatch', { knownUsage: {} });
  let vectors: number[][];
  try {
    vectors = parsed.data.map((vector) => normalizeVector(vector, dimensionsOf(args.space)));
  } catch (error) {
    if (error instanceof EmbeddingsError)
      throw new EmbeddingsError(error.code === 'vector-zero' ? 'vector-zero' : 'vector-invalid', {
        knownUsage: {},
      });
    throw error;
  }
  return {
    vectors,
    usage: {
      providerReportedInputTokens: null,
      preparedInputTokens: null,
      billedTokens: null,
    },
  };
}

const orderedVectorsResponseSchema = Type.Object({
  model: Type.Optional(Type.String({ minLength: 1 })),
  data: Type.Array(
    Type.Object({
      index: Type.Integer({ minimum: 0 }),
      embedding: Type.Array(Type.Number()),
    })
  ),
});

const voyageUsageSchema = Type.Object({ total_tokens: Type.Integer({ minimum: 0 }) });
const promptTokensUsageSchema = Type.Object({
  prompt_tokens: Type.Optional(Type.Integer({ minimum: 0 })),
});

/**
 * Ordered one-vector-per-input response for providers that report usage under their own field names
 * or not at all. The declared dimension is enforced, so an unexpected vector length fails closed.
 */
function parseOrderedVectors(args: {
  response: unknown;
  space: EmbeddingSpace;
  expectedModels: readonly string[];
  expectedCount: number;
  providerReportedInputTokens: number | null;
}): ProviderBatchResult {
  if (!Value.Check(orderedVectorsResponseSchema, args.response))
    throw new EmbeddingsError('provider-response-invalid', { knownUsage: {} });
  const parsed = args.response;
  const knownUsage = {
    providerReportedInputTokens: args.providerReportedInputTokens,
    preparedInputTokens: null,
  };
  const fail = (
    code: 'provider-response-mismatch' | 'vector-invalid' | 'vector-zero'
  ): never => {
    throw new EmbeddingsError(code, { knownUsage });
  };
  if (parsed.model !== undefined && !args.expectedModels.includes(parsed.model))
    fail('provider-response-mismatch');
  const ordered = [...parsed.data].sort((left, right) => left.index - right.index);
  if (ordered.length !== args.expectedCount || ordered.some((item, index) => item.index !== index))
    fail('provider-response-mismatch');
  let vectors: number[][];
  try {
    vectors = ordered.map((item) => normalizeVector(item.embedding, dimensionsOf(args.space)));
  } catch (error) {
    if (error instanceof EmbeddingsError)
      fail(error.code === 'vector-zero' ? 'vector-zero' : 'vector-invalid');
    throw error;
  }
  return {
    vectors,
    usage: {
      providerReportedInputTokens: args.providerReportedInputTokens,
      preparedInputTokens: null,
      billedTokens: null,
    },
  };
}

const usageField = (response: unknown, field: string): unknown => {
  if (typeof response !== 'object' || response === null || Array.isArray(response)) return undefined;
  const usage = (response as Record<string, unknown>).usage;
  if (typeof usage !== 'object' || usage === null || Array.isArray(usage)) return undefined;
  return (usage as Record<string, unknown>)[field];
};

/** Voyage reports `usage.total_tokens` rather than an OpenAI `prompt_tokens` count. */
export function parseVoyageBatchResponse(args: {
  response: unknown;
  space: EmbeddingSpace;
  expectedModels: readonly string[];
  expectedCount: number;
}): ProviderBatchResult {
  const usage: unknown = (() => {
    const holder = usageField(args.response, 'total_tokens');
    return holder === undefined ? undefined : { total_tokens: holder };
  })();
  if (!Value.Check(voyageUsageSchema, usage))
    throw new EmbeddingsError('provider-response-invalid', { knownUsage: {} });
  return parseOrderedVectors({ ...args, providerReportedInputTokens: usage.total_tokens });
}

/** Hetzner documents no embedding usage payload, so a missing count stays explicitly unknown. */
export function parseOptionalUsageBatchResponse(args: {
  response: unknown;
  space: EmbeddingSpace;
  expectedModels: readonly string[];
  expectedCount: number;
}): ProviderBatchResult {
  const reported = usageField(args.response, 'prompt_tokens');
  const usage: unknown = reported === undefined ? undefined : { prompt_tokens: reported };
  if (usage !== undefined && !Value.Check(promptTokensUsageSchema, usage))
    throw new EmbeddingsError('provider-response-invalid', { knownUsage: {} });
  const tokens = Value.Check(promptTokensUsageSchema, usage) ? (usage.prompt_tokens ?? null) : null;
  return parseOrderedVectors({ ...args, providerReportedInputTokens: tokens });
}

const cohereResponseSchema = Type.Object({
  embeddings: Type.Object({
    float: Type.Array(Type.Array(Type.Number())),
  }),
  meta: Type.Optional(
    Type.Object({
      billed_units: Type.Optional(
        Type.Object({ input_tokens: Type.Optional(Type.Number({ minimum: 0 })) })
      ),
      tokens: Type.Optional(
        Type.Object({ input_tokens: Type.Optional(Type.Number({ minimum: 0 })) })
      ),
    })
  ),
});

/**
 * Cohere `/v2/embed` returns embeddings grouped by type in input order and echoes no model id.
 * Only the requested float vectors are accepted; the count and declared dimension are enforced.
 */
export function parseCohereBatchResponse(args: {
  response: unknown;
  space: EmbeddingSpace;
  expectedCount: number;
}): ProviderBatchResult {
  if (!Value.Check(cohereResponseSchema, args.response))
    throw new EmbeddingsError('provider-response-invalid', { knownUsage: {} });
  const parsed = args.response;
  const billed = parsed.meta?.tokens?.input_tokens ?? parsed.meta?.billed_units?.input_tokens ?? null;
  const providerReportedInputTokens = billed === null ? null : Math.round(billed);
  const knownUsage = { providerReportedInputTokens, preparedInputTokens: null };
  const fail = (
    code: 'provider-response-mismatch' | 'vector-invalid' | 'vector-zero'
  ): never => {
    throw new EmbeddingsError(code, { knownUsage });
  };
  if (parsed.embeddings.float.length !== args.expectedCount) fail('provider-response-mismatch');
  let vectors: number[][];
  try {
    vectors = parsed.embeddings.float.map((vector) =>
      normalizeVector(vector, dimensionsOf(args.space))
    );
  } catch (error) {
    if (error instanceof EmbeddingsError)
      fail(error.code === 'vector-zero' ? 'vector-zero' : 'vector-invalid');
    throw error;
  }
  return {
    vectors,
    usage: { providerReportedInputTokens, preparedInputTokens: null, billedTokens: null },
  };
}

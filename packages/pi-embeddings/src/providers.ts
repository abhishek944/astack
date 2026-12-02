import { getEncoding } from 'js-tiktoken';
import { VertexProvider, vertexEmbeddingSpace } from './vertex-provider.js';
import { EmbeddingsError } from './errors.js';
import {
  EMBEDDING_DOCUMENT_PREFIX,
  EMBEDDING_FORMAT_VERSION,
  EMBEDDING_NORMALIZATION_VERSION,
  CLOUDFLARE_EMBEDDING_MODELS,
  COHERE_EMBEDDING_DIMENSIONS,
  COHERE_EMBEDDING_MODELS,
  DASHSCOPE_EMBEDDING_DIMENSIONS,
  DASHSCOPE_EMBEDDING_MODELS,
  DEFAULT_COHERE_DIMENSIONS,
  DEFAULT_DASHSCOPE_DIMENSIONS,
  DEFAULT_GEMINI_DIMENSIONS,
  DEFAULT_GEMINI_TASK_FORMAT,
  DEFAULT_VOYAGE_DIMENSIONS,
  GEMINI_EMBEDDING_MODELS,
  GEMINI_TASK_PREFIXES,
  HETZNER_EMBEDDING_DIMENSIONS,
  HETZNER_EMBEDDING_MODELS,
  JINA_EMBEDDING_DIMENSIONS,
  JINA_EMBEDDING_MODELS,
  OPENAI_EMBEDDING_DIMENSIONS,
  OPENAI_EMBEDDING_MODELS,
  OPENCODE_EMBEDDING_MODELS,
  OPENCODE_GO_EMBEDDING_MODELS,
  OPENROUTER_EMBEDDING_MODELS,
  VOYAGE_EMBEDDING_DIMENSIONS,
  VOYAGE_EMBEDDING_MODELS,
  type CohereEmbeddingDimension,
  type CohereEmbeddingModel,
  type DashScopeEmbeddingDimension,
  type EmbeddingContext,
  type EmbeddingRoute,
  type EmbeddingSettings,
  type EmbeddingSpace,
  type GeminiEmbeddingDimension,
  type GeminiEmbeddingTaskFormat,
  type JinaEmbeddingModel,
  type OpenAiEmbeddingModel,
  type OpenCodeEmbeddingModel,
  type OpenCodeGoEmbeddingModel,
  type OpenCodeRouteId,
  type OpenRouterEmbeddingModel,
  type VoyageEmbeddingDimension,
  type VoyageEmbeddingModel,
} from './schemas.js';
import { fixedOrigin, headerValueIsSafe, requestJson } from './provider-http.js';
import { acquireLocalRuntime, LOCAL_EMBEDDING_SPACE, type AcquiredLocalRuntime } from './local-runtime.js';
import type {
  EmbeddingCredentialResolver,
  EmbeddingsProvider,
  PreparedInput,
  ProviderBatchResult,
} from './provider-types.js';
import {
  parseBatchResponse,
  parseCloudflareBatchResponse,
  parseCohereBatchResponse,
  parseGeminiCountTokensResponse,
  parseGeminiEmbeddingResponse,
  parseOpenCodeBatchResponse,
  parseOptionalUsageBatchResponse,
  parseVoyageBatchResponse,
} from './response.js';

export const openaiEmbeddingSpace = (model: OpenAiEmbeddingModel): EmbeddingSpace => {
  const common = {
    provider: 'openai' as const,
    revision: null,
    quantization: null,
    runtime: null,
    format: EMBEDDING_FORMAT_VERSION,
    prefix: EMBEDDING_DOCUMENT_PREFIX,
    normalization: EMBEDDING_NORMALIZATION_VERSION,
  } as const;
  // Dimension is bound to the model so the descriptor cannot record an impossible pair.
  if (model === 'text-embedding-3-large')
    return Object.freeze({
      ...common,
      model: 'text-embedding-3-large' as const,
      dimensions: OPENAI_EMBEDDING_DIMENSIONS['text-embedding-3-large'],
    });
  return Object.freeze({
    ...common,
    model: 'text-embedding-3-small' as const,
    dimensions: OPENAI_EMBEDDING_DIMENSIONS['text-embedding-3-small'],
  });
};

export const OPENAI_EMBEDDING_SPACE: EmbeddingSpace = openaiEmbeddingSpace('text-embedding-3-small');

export const voyageEmbeddingSpace = (config: {
  model: VoyageEmbeddingModel;
  dimensions: VoyageEmbeddingDimension;
}): EmbeddingSpace =>
  Object.freeze({
    provider: 'voyage',
    model: config.model,
    revision: null,
    quantization: null,
    runtime: 'voyage-api-v1',
    dimensions: config.dimensions,
    inputType: 'document',
    format: EMBEDDING_FORMAT_VERSION,
    prefix: EMBEDDING_DOCUMENT_PREFIX,
    normalization: EMBEDDING_NORMALIZATION_VERSION,
  });

export const cohereEmbeddingSpace = (config: {
  model: CohereEmbeddingModel;
  dimensions: CohereEmbeddingDimension;
}): EmbeddingSpace =>
  Object.freeze({
    provider: 'cohere',
    model: config.model,
    revision: null,
    quantization: null,
    runtime: 'cohere-api-v2',
    dimensions: config.dimensions,
    inputType: 'search_document',
    format: EMBEDDING_FORMAT_VERSION,
    prefix: EMBEDDING_DOCUMENT_PREFIX,
    normalization: EMBEDDING_NORMALIZATION_VERSION,
  });

/** Jina's declared default is the largest documented Matryoshka size for that model. */
const jinaDefaultDimensions = (model: JinaEmbeddingModel): number => {
  const documented = JINA_EMBEDDING_DIMENSIONS[model];
  const largest = documented[documented.length - 1];
  if (largest === undefined) throw new EmbeddingsError('configuration-invalid');
  return largest;
};

/** Jina documents per-model Matryoshka sizes; an undeclared size is a configuration error. */
export const jinaEmbeddingSpace = (config: {
  model: JinaEmbeddingModel;
  dimensions: number;
}): EmbeddingSpace => {
  if (!JINA_EMBEDDING_DIMENSIONS[config.model].includes(config.dimensions))
    throw new EmbeddingsError('configuration-invalid');
  return Object.freeze({
    provider: 'jina',
    model: config.model,
    revision: null,
    quantization: null,
    runtime: 'jina-api-v1',
    dimensions: config.dimensions,
    task: 'retrieval.passage',
    format: EMBEDDING_FORMAT_VERSION,
    prefix: EMBEDDING_DOCUMENT_PREFIX,
    normalization: EMBEDDING_NORMALIZATION_VERSION,
  });
};

export const dashScopeEmbeddingSpace = (dimensions: DashScopeEmbeddingDimension): EmbeddingSpace =>
  Object.freeze({
    provider: 'dashscope',
    model: DASHSCOPE_EMBEDDING_MODELS[0],
    revision: null,
    quantization: null,
    runtime: 'dashscope-compatible-mode-v1',
    dimensions,
    format: EMBEDDING_FORMAT_VERSION,
    prefix: EMBEDDING_DOCUMENT_PREFIX,
    normalization: EMBEDDING_NORMALIZATION_VERSION,
  });

export const HETZNER_EMBEDDING_SPACE: EmbeddingSpace = Object.freeze({
  provider: 'hetzner',
  model: HETZNER_EMBEDDING_MODELS[0],
  revision: null,
  quantization: null,
  runtime: 'hetzner-inference-v1',
  dimensions: HETZNER_EMBEDDING_DIMENSIONS,
  format: EMBEDDING_FORMAT_VERSION,
  prefix: EMBEDDING_DOCUMENT_PREFIX,
  normalization: EMBEDDING_NORMALIZATION_VERSION,
});

export const SARVAM_EMBEDDING_SPACE: EmbeddingSpace = Object.freeze({
  provider: 'sarvam',
  model: 'embeddinggemma-2',
  revision: null,
  quantization: null,
  runtime: 'sarvam-v2',
  dimensions: 768,
  format: EMBEDDING_FORMAT_VERSION,
  prefix: EMBEDDING_DOCUMENT_PREFIX,
  normalization: EMBEDDING_NORMALIZATION_VERSION,
});

type CloudflarePooling = 'mean' | 'cls';

export const cloudflareEmbeddingSpace = (pooling: CloudflarePooling): EmbeddingSpace =>
  Object.freeze({
    provider: 'cloudflare',
    model: CLOUDFLARE_EMBEDDING_MODELS[0],
    revision: null,
    quantization: null,
    runtime: 'cloudflare-workers-ai',
    dimensions: 768,
    pooling,
    format: EMBEDDING_FORMAT_VERSION,
    prefix: EMBEDDING_DOCUMENT_PREFIX,
    normalization: EMBEDDING_NORMALIZATION_VERSION,
  });

export const geminiEmbeddingSpace = (config: {
  dimensions: GeminiEmbeddingDimension;
  taskFormat: GeminiEmbeddingTaskFormat;
}): EmbeddingSpace =>
  Object.freeze({
    provider: 'gemini',
    model: GEMINI_EMBEDDING_MODELS[0],
    revision: null,
    quantization: null,
    runtime: 'gemini-api-v1beta',
    dimensions: config.dimensions,
    taskFormat: config.taskFormat,
    format: EMBEDDING_FORMAT_VERSION,
    prefix: GEMINI_TASK_PREFIXES[config.taskFormat],
    normalization: EMBEDDING_NORMALIZATION_VERSION,
  });

export const OPENCODE_CONSOLE_EMBEDDINGS_URL =
  'https://opencode.ai/inference/openai/v1/embeddings';
export const OPENCODE_GO_EMBEDDINGS_URL =
  'https://opencode.ai/inference/go/openai/v1/embeddings';
const OPENCODE_USER_AGENT = 'pi-embeddings';

const OPENAI_MODEL = 'text-embedding-3-small';
const SARVAM_MODEL = 'embeddinggemma-2';
const SARVAM_ORIGIN = 'https://api.sarvam.ai';
const OPENROUTER_EMBEDDINGS_URL = 'https://openrouter.ai/api/v1/embeddings';
const CLOUDFLARE_ORIGIN = 'https://api.cloudflare.com/client/v4/accounts';
const GEMINI_ORIGIN = 'https://generativelanguage.googleapis.com';
const GEMINI_MAX_INPUT_TOKENS = 8192;

const OPENAI_MAX_INPUT_TOKENS = 8192;
const OPENAI_MAX_REQUEST_INPUTS = 2048;
const OPENAI_MAX_REQUEST_TOKENS = 300000;

/** Voyage documents a 1000-input list ceiling; aggregate caps are provider-enforced only. */
const VOYAGE_ORIGIN = 'https://api.voyageai.com';
const VOYAGE_MAX_REQUEST_INPUTS = 1000;
/** Cohere documents a maximum of 96 texts per call. */
const COHERE_ORIGIN = 'https://api.cohere.com';
const COHERE_MAX_REQUEST_INPUTS = 96;
/** Jina publishes RPM/TPM rate limits but no per-request input count ceiling. */
const JINA_EMBEDDINGS_URL = 'https://api.jina.ai/v1/embeddings';
/** Model Studio documents at most 20 rows per request for qwen3.7-text-embedding. */
const DASHSCOPE_EMBEDDINGS_PATH = '/compatible-mode/v1/embeddings';
const DASHSCOPE_MAX_REQUEST_INPUTS = 20;
/** Hetzner publishes a 32 MiB body ceiling and about 1M recommended tokens, no count cap. */
const HETZNER_EMBEDDINGS_URL = 'https://inference.hetzner.com/v1/embeddings';

const VOYAGE_INPUT_TYPE = 'document' as const;
const COHERE_INPUT_TYPE = 'search_document' as const;
const JINA_TASK = 'retrieval.passage' as const;

const isOneOf = <T extends string>(values: readonly T[], value: string): value is T =>
  values.some((candidate) => candidate === value);

export const opencodeEmbeddingSpace = (args: {
  provider: OpenCodeRouteId;
  model: string;
  dimensions: number | null;
}): EmbeddingSpace => {
  const common: {
    readonly revision: null;
    readonly quantization: null;
    readonly dimensions: number | null;
    readonly format: typeof EMBEDDING_FORMAT_VERSION;
    readonly prefix: typeof EMBEDDING_DOCUMENT_PREFIX;
    readonly normalization: typeof EMBEDDING_NORMALIZATION_VERSION;
  } = {
    revision: null,
    quantization: null,
    dimensions: args.dimensions,
    format: EMBEDDING_FORMAT_VERSION,
    prefix: EMBEDDING_DOCUMENT_PREFIX,
    normalization: EMBEDDING_NORMALIZATION_VERSION,
  };
  if (args.provider === 'opencode') {
    if (!isOneOf<OpenCodeEmbeddingModel>(OPENCODE_EMBEDDING_MODELS, args.model))
      throw new EmbeddingsError('configuration-invalid');
    const space: EmbeddingSpace = {
      ...common,
      provider: 'opencode',
      model: args.model,
      runtime: 'opencode-console-embeddings-v1',
    };
    return Object.freeze(space);
  }
  if (!isOneOf<OpenCodeGoEmbeddingModel>(OPENCODE_GO_EMBEDDING_MODELS, args.model))
    throw new EmbeddingsError('configuration-invalid');
  const space: EmbeddingSpace = {
    ...common,
    provider: 'opencode-go',
    model: args.model,
    runtime: 'opencode-go-embeddings-v1',
  };
  return Object.freeze(space);
};

const trim = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === '' ? undefined : trimmed;
};

export const routeKey = (route: EmbeddingRoute): string => `${route.provider}\u0000${route.model}`;

export type OpenCodeCredentialAvailability = Readonly<Partial<Record<OpenCodeRouteId, boolean>>>;

export type EmbeddingDiagnostic = Readonly<{
  readonly code: string;
  readonly severity: 'error' | 'warning' | 'info';
}>;

/** Diagnostics are provider-free and never contain keys, origins or model paths. */
export function routeDiagnostics(
  settings: EmbeddingSettings,
  route: EmbeddingRoute,
  piCredentialAvailable: OpenCodeCredentialAvailability = {}
): EmbeddingDiagnostic[] {
  const diagnostics: EmbeddingDiagnostic[] = [];
  const add = (code: string, severity: EmbeddingDiagnostic['severity'] = 'error'): void => {
    diagnostics.push({ code, severity });
  };
  switch (route.provider) {
    case 'local': {
      const local = settings.providers?.local;
      if (trim(local?.executable) === undefined || trim(local?.modelPath) === undefined)
        add('local-assets-unconfigured');
      break;
    }
    case 'openai':
      if (trim(settings.providers?.openai?.apiKey) === undefined && trim(process.env.OPENAI_API_KEY) === undefined)
        add('openai-key-unconfigured');
      break;
    case 'sarvam':
      if (trim(settings.providers?.sarvam?.apiKey) === undefined && trim(process.env.SARVAM_API_KEY) === undefined)
        add('sarvam-key-unconfigured');
      break;
    case 'gateway': {
      const gateway = settings.providers?.gateway;
      if (trim(gateway?.baseUrl) === undefined && trim(process.env.LITELLM_BASE_URL) === undefined)
        add('gateway-base-url-unconfigured');
      if (trim(gateway?.apiKey) === undefined && trim(process.env.LITELLM_INFERENCE_KEY) === undefined)
        add('gateway-key-unconfigured');
      break;
    }
    case 'openrouter':
      if (trim(settings.providers?.openrouter?.apiKey) === undefined && trim(process.env.OPENROUTER_API_KEY) === undefined)
        add('openrouter-key-unconfigured');
      break;
    case 'cloudflare': {
      const cloudflare = settings.providers?.cloudflare;
      if (trim(cloudflare?.accountId) === undefined && trim(process.env.CLOUDFLARE_ACCOUNT_ID) === undefined)
        add('cloudflare-account-unconfigured');
      if (trim(cloudflare?.apiKey) === undefined && trim(process.env.CLOUDFLARE_API_TOKEN) === undefined)
        add('cloudflare-key-unconfigured');
      if (trim(cloudflare?.gatewayId) === undefined && trim(process.env.CLOUDFLARE_AI_GATEWAY_ID) === undefined)
        add('cloudflare-gateway-unconfigured');
      break;
    }
    case 'gemini':
      if (trim(settings.providers?.gemini?.apiKey) === undefined && trim(process.env.GEMINI_API_KEY) === undefined)
        add('gemini-key-unconfigured');
      break;
    case 'opencode':
      if (
        trim(settings.providers?.opencode?.apiKey) === undefined &&
        trim(process.env.OPENCODE_API_KEY) === undefined &&
        piCredentialAvailable.opencode !== true
      )
        add('opencode-key-unconfigured');
      break;
    case 'opencode-go':
      if (
        trim(settings.providers?.['opencode-go']?.apiKey) === undefined &&
        trim(process.env.OPENCODE_API_KEY) === undefined &&
        piCredentialAvailable['opencode-go'] !== true
      )
        add('opencode-go-key-unconfigured');
      break;
    case 'vertex':
      if (settings.providers?.vertex === undefined) add('vertex-configuration-unconfigured');
      // Provider-free diagnostics cannot establish ADC, IAM, quota or live model availability.
      break;
    case 'voyage':
      if (trim(settings.providers?.voyage?.apiKey) === undefined && trim(process.env.VOYAGE_API_KEY) === undefined)
        add('voyage-key-unconfigured');
      break;
    case 'cohere':
      if (trim(settings.providers?.cohere?.apiKey) === undefined && trim(process.env.COHERE_API_KEY) === undefined)
        add('cohere-key-unconfigured');
      break;
    case 'jina':
      if (trim(settings.providers?.jina?.apiKey) === undefined && trim(process.env.JINA_API_KEY) === undefined)
        add('jina-key-unconfigured');
      break;
    case 'dashscope': {
      const dashscope = settings.providers?.dashscope;
      if (trim(dashscope?.baseUrl) === undefined && trim(process.env.DASHSCOPE_BASE_URL) === undefined)
        add('dashscope-base-url-unconfigured');
      if (trim(dashscope?.apiKey) === undefined && trim(process.env.DASHSCOPE_API_KEY) === undefined)
        add('dashscope-key-unconfigured');
      break;
    }
    case 'hetzner':
      if (
        trim(settings.providers?.hetzner?.apiKey) === undefined &&
        trim(process.env.HETZNER_INFERENCE_TOKEN) === undefined
      )
        add('hetzner-key-unconfigured');
      break;
  }
  return diagnostics;
}

const credential = (configured: string | undefined, env: string | undefined): string => {
  const value = trim(configured) ?? trim(env);
  if (value === undefined) throw new EmbeddingsError('missing-credentials');
  return value;
};

const headerCredential = (configured: string | undefined, env: string | undefined): string => {
  const value = credential(configured, env);
  if (!headerValueIsSafe(value)) throw new EmbeddingsError('configuration-invalid');
  return value;
};

const safeHeaderValue = (value: string): string => {
  if (!headerValueIsSafe(value)) throw new EmbeddingsError('configuration-invalid');
  return value;
};

/** Host-provided provider keys are read only when a route is acquired; errors never carry a value. */
async function openCodeCredential(args: {
  route: OpenCodeRouteId;
  settings: EmbeddingSettings;
  resolver: EmbeddingCredentialResolver | undefined;
}): Promise<string> {
  const configured =
    args.route === 'opencode'
      ? args.settings.providers?.opencode?.apiKey
      : args.settings.providers?.['opencode-go']?.apiKey;
  const explicit = trim(configured);
  if (explicit !== undefined) return safeHeaderValue(explicit);
  if (args.resolver !== undefined) {
    try {
      const resolved = trim(await args.resolver(args.route));
      if (resolved !== undefined) return safeHeaderValue(resolved);
    } catch {
      // A host resolver that cannot supply a key leaves the trusted environment fallback intact.
    }
  }
  return headerCredential(undefined, process.env.OPENCODE_API_KEY);
}

/** The documented text-string path avoids the token-array schema contradiction without truncating. */
const openAIPrepare = (
  encoding: ReturnType<typeof getEncoding>,
  text: string,
  signal: AbortSignal
): PreparedInput => {
  signal.throwIfAborted();
  const prepared = EMBEDDING_DOCUMENT_PREFIX + text;
  const tokens = encoding.encode(prepared, [], []);
  if (tokens.length > OPENAI_MAX_INPUT_TOKENS) throw new EmbeddingsError('input-too-long');
  if (encoding.decode(tokens) !== prepared) throw new EmbeddingsError('tokenizer-roundtrip-failed');
  return { kind: 'text', text: prepared, tokenCount: tokens.length };
};

const preparedTokens = (inputs: readonly PreparedInput[]): number =>
  inputs.reduce((sum, input) => sum + (input.kind === 'tokens' ? input.tokens.length : (input.tokenCount ?? 0)), 0);

const providerTexts = (inputs: readonly PreparedInput[]): string[] =>
  inputs.map((input) => {
    if (input.kind !== 'text') throw new EmbeddingsError('provider-response-invalid');
    return input.text;
  });

const openRouterCanonicalModel = (model: OpenRouterEmbeddingModel): OpenAiEmbeddingModel =>
  model === 'openai/text-embedding-3-large' ? 'text-embedding-3-large' : 'text-embedding-3-small';

class OpenAiProvider implements EmbeddingsProvider {
  readonly route = 'openai' as const;
  readonly model: OpenAiEmbeddingModel;
  readonly space: EmbeddingSpace;
  readonly maxRequestInputs = OPENAI_MAX_REQUEST_INPUTS;
  readonly maxRequestTokens = OPENAI_MAX_REQUEST_TOKENS;
  readonly #encoding = getEncoding('cl100k_base');
  readonly #key: string;

  constructor(model: OpenAiEmbeddingModel, key: string) {
    this.model = model;
    this.space = openaiEmbeddingSpace(model);
    this.#key = key;
  }

  async prepare(text: string, signal: AbortSignal): Promise<PreparedInput> {
    return openAIPrepare(this.#encoding, text, signal);
  }

  async embed(inputs: readonly PreparedInput[], signal: AbortSignal): Promise<ProviderBatchResult> {
    const response = await requestJson({
      url: new URL('https://api.openai.com/v1/embeddings'),
      signal,
      headers: { authorization: `Bearer ${this.#key}` },
      body: {
        model: this.model,
        dimensions: this.space.dimensions,
        input: providerTexts(inputs),
        encoding_format: 'float',
      },
    });
    return parseBatchResponse({
      response,
      space: this.space,
      expectedPreparedTokens: preparedTokens(inputs),
      preparedInputTokens: preparedTokens(inputs),
    });
  }

  async close(): Promise<void> {
    // js-tiktoken is pure JavaScript and owns no process or handle.
  }
}

class OpenCodeProvider implements EmbeddingsProvider {
  readonly route: OpenCodeRouteId;
  readonly model: string;
  readonly space: EmbeddingSpace;
  // OpenCode documents per-input context requirements but publishes no aggregate request ceiling.
  readonly maxRequestInputs = Number.POSITIVE_INFINITY;
  readonly maxRequestTokens = Number.POSITIVE_INFINITY;
  readonly #url: URL;
  readonly #key: string;

  constructor(args: {
    route: OpenCodeRouteId;
    model: string;
    key: string;
    url: URL;
  }) {
    this.route = args.route;
    this.model = args.model;
    this.space = opencodeEmbeddingSpace({
      provider: args.route,
      model: args.model,
      dimensions: null,
    });
    this.#url = args.url;
    this.#key = args.key;
  }

  async prepare(text: string, signal: AbortSignal): Promise<PreparedInput> {
    signal.throwIfAborted();
    return { kind: 'text', text: EMBEDDING_DOCUMENT_PREFIX + text, tokenCount: null };
  }

  async embed(inputs: readonly PreparedInput[], signal: AbortSignal): Promise<ProviderBatchResult> {
    const parsed = parseOpenCodeBatchResponse({
      response: await requestJson({
        url: this.#url,
        signal,
        headers: {
          authorization: `Bearer ${this.#key}`,
          'user-agent': OPENCODE_USER_AGENT,
        },
        body: {
          model: this.model,
          input: providerTexts(inputs),
          encoding_format: 'float',
        },
      }),
      expectedModels: [this.model],
      expectedCount: inputs.length,
    });
    return {
      vectors: parsed.vectors,
      usage: parsed.usage,
      space: opencodeEmbeddingSpace({
        provider: this.route,
        model: this.model,
        dimensions: parsed.dimensions,
      }),
    };
  }

  async close(): Promise<void> {
    // Native fetch owns no long-lived resource.
  }
}

class SarvamProvider implements EmbeddingsProvider {
  readonly route = 'sarvam' as const;
  readonly model = SARVAM_MODEL;
  readonly space: EmbeddingSpace = SARVAM_EMBEDDING_SPACE;
  // The service enforces its documented per-string token estimate and publishes no aggregate cap.
  readonly maxRequestInputs = Number.POSITIVE_INFINITY;
  readonly maxRequestTokens = Number.POSITIVE_INFINITY;
  readonly #key: string;

  constructor(key: string) {
    this.#key = key;
  }

  async prepare(text: string, signal: AbortSignal): Promise<PreparedInput> {
    signal.throwIfAborted();
    return { kind: 'text', text: EMBEDDING_DOCUMENT_PREFIX + text, tokenCount: null };
  }

  async embed(inputs: readonly PreparedInput[], signal: AbortSignal): Promise<ProviderBatchResult> {
    const response = await requestJson({
      url: new URL('/v2/embeddings', SARVAM_ORIGIN),
      signal,
      headers: { 'api-subscription-key': this.#key },
      body: { model: this.model, input: providerTexts(inputs), encoding_format: 'float' },
    });
    return parseBatchResponse({ response, space: this.space, expectedModels: [this.model] });
  }

  async close(): Promise<void> {
    // Native fetch owns no long-lived resource.
  }
}

type GatewaySettings = NonNullable<NonNullable<EmbeddingSettings['providers']>['gateway']>;

class GatewayProvider implements EmbeddingsProvider {
  readonly route = 'gateway' as const;
  readonly model: string;
  readonly space: EmbeddingSpace = OPENAI_EMBEDDING_SPACE;
  readonly maxRequestInputs = OPENAI_MAX_REQUEST_INPUTS;
  readonly maxRequestTokens = OPENAI_MAX_REQUEST_TOKENS;
  readonly #encoding = getEncoding('cl100k_base');
  readonly #origin: URL;
  readonly #key: string;
  readonly #stage: 'dev' | 'prod';

  constructor(config: GatewaySettings, origin: URL, key: string) {
    this.model = config.model;
    this.#origin = origin;
    this.#key = key;
    this.#stage = config.stage;
  }

  async prepare(text: string, signal: AbortSignal): Promise<PreparedInput> {
    return openAIPrepare(this.#encoding, text, signal);
  }

  async embed(
    inputs: readonly PreparedInput[],
    signal: AbortSignal,
    context: EmbeddingContext | undefined
  ): Promise<ProviderBatchResult> {
    if (
      context === undefined ||
      !headerValueIsSafe(context.endUser) ||
      context.tags.length === 0 ||
      context.tags.some((tag) => !headerValueIsSafe(tag))
    )
      throw new EmbeddingsError('attribution-unavailable');
    const response = await requestJson({
      url: new URL('/v1/embeddings', this.#origin),
      signal,
      headers: {
        authorization: `Bearer ${this.#key}`,
        'x-litellm-customer-id': context.endUser,
        'x-litellm-tags': context.tags.join(','),
      },
      body: {
        model: this.model,
        dimensions: this.space.dimensions,
        input: providerTexts(inputs),
        encoding_format: 'float',
      },
    });
    const count = preparedTokens(inputs);
    return parseBatchResponse({
      response,
      space: this.space,
      expectedModels: [this.space.model, this.model],
      expectedPreparedTokens: count,
      preparedInputTokens: count,
    });
  }

  async close(): Promise<void> {
    // js-tiktoken is pure JavaScript and owns no process or handle.
  }
}

class OpenRouterProvider implements EmbeddingsProvider {
  readonly route = 'openrouter' as const;
  readonly model: OpenRouterEmbeddingModel;
  readonly space: EmbeddingSpace;
  readonly maxRequestInputs = OPENAI_MAX_REQUEST_INPUTS;
  readonly maxRequestTokens = OPENAI_MAX_REQUEST_TOKENS;
  readonly #encoding = getEncoding('cl100k_base');
  readonly #key: string;

  constructor(model: OpenRouterEmbeddingModel, key: string) {
    this.model = model;
    this.space = openaiEmbeddingSpace(openRouterCanonicalModel(model));
    this.#key = key;
  }

  async prepare(text: string, signal: AbortSignal): Promise<PreparedInput> {
    return openAIPrepare(this.#encoding, text, signal);
  }

  async embed(inputs: readonly PreparedInput[], signal: AbortSignal): Promise<ProviderBatchResult> {
    const response = await requestJson({
      url: new URL(OPENROUTER_EMBEDDINGS_URL),
      signal,
      headers: { authorization: `Bearer ${this.#key}` },
      body: {
        model: this.model,
        dimensions: this.space.dimensions,
        input: providerTexts(inputs),
        encoding_format: 'float',
      },
    });
    const count = preparedTokens(inputs);
    return parseBatchResponse({
      response,
      space: this.space,
      expectedModels: [this.model],
      expectedPreparedTokens: count,
      preparedInputTokens: count,
    });
  }

  async close(): Promise<void> {
    // js-tiktoken is pure JavaScript and owns no process or handle.
  }
}

class VoyageProvider implements EmbeddingsProvider {
  readonly route = 'voyage' as const;
  readonly model: VoyageEmbeddingModel;
  readonly space: EmbeddingSpace;
  // Voyage documents a 1000-input list ceiling; aggregate token caps stay provider-enforced.
  readonly maxRequestInputs = VOYAGE_MAX_REQUEST_INPUTS;
  readonly maxRequestTokens = Number.POSITIVE_INFINITY;
  readonly #key: string;

  constructor(config: {
    model: VoyageEmbeddingModel;
    dimensions: VoyageEmbeddingDimension;
    key: string;
  }) {
    this.model = config.model;
    this.space = voyageEmbeddingSpace({ model: config.model, dimensions: config.dimensions });
    this.#key = config.key;
  }

  async prepare(text: string, signal: AbortSignal): Promise<PreparedInput> {
    signal.throwIfAborted();
    return { kind: 'text', text: EMBEDDING_DOCUMENT_PREFIX + text, tokenCount: null };
  }

  async embed(inputs: readonly PreparedInput[], signal: AbortSignal): Promise<ProviderBatchResult> {
    const response = await requestJson({
      url: new URL('/v1/embeddings', VOYAGE_ORIGIN),
      signal,
      headers: { authorization: `Bearer ${this.#key}` },
      body: {
        model: this.model,
        input: providerTexts(inputs),
        input_type: VOYAGE_INPUT_TYPE,
        output_dimension: this.space.dimensions,
        // This package never truncates, so an over-length input must fail instead of being cut.
        truncation: false,
      },
    });
    return parseVoyageBatchResponse({
      response,
      space: this.space,
      expectedModels: [this.model],
      expectedCount: inputs.length,
    });
  }

  async close(): Promise<void> {
    // Native fetch owns no long-lived resource.
  }
}

class CohereProvider implements EmbeddingsProvider {
  readonly route = 'cohere' as const;
  readonly model: CohereEmbeddingModel;
  readonly space: EmbeddingSpace;
  /** Cohere rejects more than 96 texts in one call. */
  readonly maxRequestInputs = COHERE_MAX_REQUEST_INPUTS;
  readonly maxRequestTokens = Number.POSITIVE_INFINITY;
  readonly #key: string;

  constructor(config: {
    model: CohereEmbeddingModel;
    dimensions: CohereEmbeddingDimension;
    key: string;
  }) {
    this.model = config.model;
    this.space = cohereEmbeddingSpace({ model: config.model, dimensions: config.dimensions });
    this.#key = config.key;
  }

  async prepare(text: string, signal: AbortSignal): Promise<PreparedInput> {
    signal.throwIfAborted();
    return { kind: 'text', text: EMBEDDING_DOCUMENT_PREFIX + text, tokenCount: null };
  }

  async embed(inputs: readonly PreparedInput[], signal: AbortSignal): Promise<ProviderBatchResult> {
    const response = await requestJson({
      url: new URL('/v2/embed', COHERE_ORIGIN),
      signal,
      headers: { authorization: `Bearer ${this.#key}` },
      body: {
        model: this.model,
        input_type: COHERE_INPUT_TYPE,
        texts: providerTexts(inputs),
        embedding_types: ['float'],
        output_dimension: this.space.dimensions,
        // Default is END; refuse instead of silently shortening an over-length input.
        truncate: 'NONE',
      },
    });
    return parseCohereBatchResponse({ response, space: this.space, expectedCount: inputs.length });
  }

  async close(): Promise<void> {
    // Native fetch owns no long-lived resource.
  }
}

class JinaProvider implements EmbeddingsProvider {
  readonly route = 'jina' as const;
  readonly model: JinaEmbeddingModel;
  readonly space: EmbeddingSpace;
  // Jina publishes RPM/TPM limits but no per-request input count ceiling.
  readonly maxRequestInputs = Number.POSITIVE_INFINITY;
  readonly maxRequestTokens = Number.POSITIVE_INFINITY;
  readonly #key: string;

  constructor(config: { model: JinaEmbeddingModel; dimensions: number; key: string }) {
    this.model = config.model;
    this.space = jinaEmbeddingSpace({ model: config.model, dimensions: config.dimensions });
    this.#key = config.key;
  }

  async prepare(text: string, signal: AbortSignal): Promise<PreparedInput> {
    signal.throwIfAborted();
    return { kind: 'text', text: EMBEDDING_DOCUMENT_PREFIX + text, tokenCount: null };
  }

  async embed(inputs: readonly PreparedInput[], signal: AbortSignal): Promise<ProviderBatchResult> {
    const response = await requestJson({
      url: new URL(JINA_EMBEDDINGS_URL),
      signal,
      headers: { authorization: `Bearer ${this.#key}` },
      body: {
        model: this.model,
        input: providerTexts(inputs),
        task: JINA_TASK,
        dimensions: this.space.dimensions,
        embedding_type: 'float',
        // The package owns normalization and never truncates, so both are disabled explicitly.
        normalized: false,
        truncate: false,
      },
    });
    return parseBatchResponse({ response, space: this.space, expectedModels: [this.model] });
  }

  async close(): Promise<void> {
    // Native fetch owns no long-lived resource.
  }
}

class DashScopeProvider implements EmbeddingsProvider {
  readonly route = 'dashscope' as const;
  readonly model = DASHSCOPE_EMBEDDING_MODELS[0];
  readonly space: EmbeddingSpace;
  /** Model Studio documents at most 20 rows per request for this model. */
  readonly maxRequestInputs = DASHSCOPE_MAX_REQUEST_INPUTS;
  readonly maxRequestTokens = Number.POSITIVE_INFINITY;
  readonly #url: URL;
  readonly #key: string;

  constructor(config: { origin: URL; dimensions: DashScopeEmbeddingDimension; key: string }) {
    this.#url = new URL(DASHSCOPE_EMBEDDINGS_PATH, config.origin);
    this.#key = config.key;
    this.space = dashScopeEmbeddingSpace(config.dimensions);
  }

  async prepare(text: string, signal: AbortSignal): Promise<PreparedInput> {
    signal.throwIfAborted();
    return { kind: 'text', text: EMBEDDING_DOCUMENT_PREFIX + text, tokenCount: null };
  }

  async embed(inputs: readonly PreparedInput[], signal: AbortSignal): Promise<ProviderBatchResult> {
    const response = await requestJson({
      url: this.#url,
      signal,
      headers: { authorization: `Bearer ${this.#key}` },
      body: {
        model: this.model,
        input: providerTexts(inputs),
        dimensions: this.space.dimensions,
        encoding_format: 'float',
      },
    });
    return parseBatchResponse({ response, space: this.space, expectedModels: [this.model] });
  }

  async close(): Promise<void> {
    // Native fetch owns no long-lived resource.
  }
}

class HetznerProvider implements EmbeddingsProvider {
  readonly route = 'hetzner' as const;
  readonly model = HETZNER_EMBEDDING_MODELS[0];
  readonly space: EmbeddingSpace = HETZNER_EMBEDDING_SPACE;
  // Hetzner documents a 32 MiB body ceiling and no fixed input count.
  readonly maxRequestInputs = Number.POSITIVE_INFINITY;
  readonly maxRequestTokens = Number.POSITIVE_INFINITY;
  readonly #key: string;

  constructor(key: string) {
    this.#key = key;
  }

  async prepare(text: string, signal: AbortSignal): Promise<PreparedInput> {
    signal.throwIfAborted();
    return { kind: 'text', text: EMBEDDING_DOCUMENT_PREFIX + text, tokenCount: null };
  }

  async embed(inputs: readonly PreparedInput[], signal: AbortSignal): Promise<ProviderBatchResult> {
    const response = await requestJson({
      url: new URL(HETZNER_EMBEDDINGS_URL),
      signal,
      headers: { authorization: `Bearer ${this.#key}` },
      // Hetzner documents `float` and `base64` for this endpoint; float is the value this package records.
      body: { model: this.model, input: providerTexts(inputs), encoding_format: 'float' },
    });
    return parseOptionalUsageBatchResponse({
      response,
      space: this.space,
      expectedModels: [this.model],
      expectedCount: inputs.length,
    });
  }

  async close(): Promise<void> {
    // Native fetch owns no long-lived resource.
  }
}

class CloudflareProvider implements EmbeddingsProvider {
  readonly route = 'cloudflare' as const;
  readonly model = CLOUDFLARE_EMBEDDING_MODELS[0];
  readonly space: EmbeddingSpace;
  // Workers AI documents a 512-token input ceiling for this model but no aggregate request cap.
  // The model-owned tokenizer is not available here, so no approximate local cap is invented.
  readonly maxRequestInputs = Number.POSITIVE_INFINITY;
  readonly maxRequestTokens = Number.POSITIVE_INFINITY;
  readonly #url: URL;
  readonly #key: string;
  readonly #gatewayId: string;
  readonly #pooling: CloudflarePooling;

  constructor(config: {
    accountId: string;
    apiKey: string;
    gatewayId: string;
    model: typeof CLOUDFLARE_EMBEDDING_MODELS[number];
    pooling: CloudflarePooling;
  }) {
    this.#url = new URL(
      `${CLOUDFLARE_ORIGIN}/${encodeURIComponent(config.accountId)}/ai/run/${config.model}`
    );
    this.#key = config.apiKey;
    this.#gatewayId = config.gatewayId;
    this.#pooling = config.pooling;
    this.space = cloudflareEmbeddingSpace(config.pooling);
    // The model is pinned from settings; this guard keeps the fixed URL invariant explicit.
    if (config.model !== CLOUDFLARE_EMBEDDING_MODELS[0])
      throw new EmbeddingsError('configuration-invalid');
  }

  async prepare(text: string, signal: AbortSignal): Promise<PreparedInput> {
    signal.throwIfAborted();
    return { kind: 'text', text: EMBEDDING_DOCUMENT_PREFIX + text, tokenCount: null };
  }

  async embed(inputs: readonly PreparedInput[], signal: AbortSignal): Promise<ProviderBatchResult> {
    const response = await requestJson({
      url: this.#url,
      signal,
      headers: {
        authorization: `Bearer ${this.#key}`,
        'cf-aig-gateway-id': this.#gatewayId,
      },
      body: { text: providerTexts(inputs), pooling: this.#pooling },
    });
    return parseCloudflareBatchResponse({
      response,
      space: this.space,
      expectedCount: inputs.length,
    });
  }

  async close(): Promise<void> {
    // Native fetch owns no long-lived resource.
  }
}

class GeminiProvider implements EmbeddingsProvider {
  readonly route = 'gemini' as const;
  readonly model = GEMINI_EMBEDDING_MODELS[0];
  readonly space: EmbeddingSpace;
  // One exact prepared prompt is counted and embedded per request; no vector is accepted unless the
  // embed response token count equals that preflight count.
  readonly maxRequestInputs = 1;
  readonly maxRequestTokens = Number.POSITIVE_INFINITY;
  readonly #url = new URL(`/v1beta/models/${GEMINI_EMBEDDING_MODELS[0]}:embedContent`, GEMINI_ORIGIN);
  readonly #countUrl = new URL(
    `/v1beta/models/${GEMINI_EMBEDDING_MODELS[0]}:countTokens`,
    GEMINI_ORIGIN
  );
  readonly #key: string;
  readonly #taskFormat: GeminiEmbeddingTaskFormat;

  constructor(key: string, config: {
    dimensions: GeminiEmbeddingDimension;
    taskFormat: GeminiEmbeddingTaskFormat;
  }) {
    this.#key = key;
    this.#taskFormat = config.taskFormat;
    this.space = geminiEmbeddingSpace(config);
  }

  async prepare(text: string, signal: AbortSignal): Promise<PreparedInput> {
    signal.throwIfAborted();
    const prepared = GEMINI_TASK_PREFIXES[this.#taskFormat] + text;
    const response = await requestJson({
      url: this.#countUrl,
      signal,
      headers: { 'x-goog-api-key': this.#key },
      body: { contents: [{ parts: [{ text: prepared }] }] },
    });
    const tokenCount = parseGeminiCountTokensResponse(response);
    if (tokenCount > GEMINI_MAX_INPUT_TOKENS)
      throw new EmbeddingsError('input-too-long', {
        knownUsage: { preparedInputTokens: tokenCount },
      });
    return { kind: 'text', text: prepared, tokenCount };
  }

  async embed(inputs: readonly PreparedInput[], signal: AbortSignal): Promise<ProviderBatchResult> {
    const text = providerTexts(inputs)[0];
    if (inputs.length !== 1 || text === undefined)
      throw new EmbeddingsError('provider-response-invalid');
    const preparedInputTokens = preparedTokens(inputs);
    const response = await requestJson({
      url: this.#url,
      signal,
      headers: { 'x-goog-api-key': this.#key },
      body: {
        model: `models/${this.model}`,
        content: { parts: [{ text }] },
        output_dimensionality: this.space.dimensions,
      },
    });
    return parseGeminiEmbeddingResponse({
      response,
      space: this.space,
      maxInputTokens: GEMINI_MAX_INPUT_TOKENS,
      preparedInputTokens,
    });
  }

  async close(): Promise<void> {
    // Native fetch owns no long-lived resource.
  }
}

export type AcquiredProvider = Readonly<{
  readonly provider: EmbeddingsProvider;
  readonly release: () => Promise<void>;
}>;

const noRelease = async (): Promise<void> => undefined;

/** Resolve a configured route only when that route is actually about to be used. */
export async function acquireProvider({
  settings,
  route,
  signal,
  credentialResolver,
}: {
  settings: EmbeddingSettings;
  route: EmbeddingRoute;
  signal: AbortSignal;
  credentialResolver?: EmbeddingCredentialResolver | undefined;
}): Promise<AcquiredProvider> {
  switch (route.provider) {
    case 'local': {
      const local = settings.providers?.local;
      const executable = trim(local?.executable);
      const modelPath = trim(local?.modelPath);
      if (local === undefined || executable === undefined || modelPath === undefined)
        throw new EmbeddingsError('configuration-invalid');
      const acquired: AcquiredLocalRuntime = await acquireLocalRuntime(
        { executable, modelPath, port: local.port ?? 8791 },
        signal
      );
      return { provider: acquired.provider, release: acquired.release };
    }
    case 'openai': {
      if (!isOneOf<OpenAiEmbeddingModel>(OPENAI_EMBEDDING_MODELS, route.model))
        throw new EmbeddingsError('configuration-invalid');
      return {
        provider: new OpenAiProvider(
          route.model,
          credential(settings.providers?.openai?.apiKey, process.env.OPENAI_API_KEY)
        ),
        release: noRelease,
      };
    }
    case 'sarvam':
      return {
        provider: new SarvamProvider(
          credential(settings.providers?.sarvam?.apiKey, process.env.SARVAM_API_KEY)
        ),
        release: noRelease,
      };
    case 'gateway': {
      const configured = settings.providers?.gateway;
      const baseUrl = trim(configured?.baseUrl) ?? trim(process.env.LITELLM_BASE_URL);
      const key = credential(configured?.apiKey, process.env.LITELLM_INFERENCE_KEY);
      const rawModel = trim(configured?.model) ?? trim(process.env.LITELLM_EMBEDDING_MODEL) ?? OPENAI_MODEL;
      if (
        rawModel !== 'text-embedding-3-small' &&
        rawModel !== 'openai/text-embedding-3-small'
      )
        throw new EmbeddingsError('configuration-invalid');
      const stage = configured?.stage ?? 'dev';
      if (baseUrl === undefined) throw new EmbeddingsError('configuration-invalid');
      const gateway: GatewaySettings = { baseUrl, apiKey: key, model: rawModel, stage };
      return {
        provider: new GatewayProvider(gateway, fixedOrigin(baseUrl), key),
        release: noRelease,
      };
    }
    case 'openrouter': {
      if (!isOneOf<OpenRouterEmbeddingModel>(OPENROUTER_EMBEDDING_MODELS, route.model))
        throw new EmbeddingsError('configuration-invalid');
      return {
        provider: new OpenRouterProvider(
          route.model,
          headerCredential(settings.providers?.openrouter?.apiKey, process.env.OPENROUTER_API_KEY)
        ),
        release: noRelease,
      };
    }
    case 'cloudflare': {
      const configured = settings.providers?.cloudflare;
      const accountId = trim(configured?.accountId) ?? trim(process.env.CLOUDFLARE_ACCOUNT_ID);
      const gatewayId = trim(configured?.gatewayId) ?? trim(process.env.CLOUDFLARE_AI_GATEWAY_ID);
      if (accountId === undefined || gatewayId === undefined)
        throw new EmbeddingsError('configuration-invalid');
      if (!headerValueIsSafe(accountId) || !headerValueIsSafe(gatewayId))
        throw new EmbeddingsError('configuration-invalid');
      const model = trim(configured?.model) ?? CLOUDFLARE_EMBEDDING_MODELS[0];
      if (model !== CLOUDFLARE_EMBEDDING_MODELS[0]) throw new EmbeddingsError('configuration-invalid');
      const pooling: CloudflarePooling = configured?.pooling ?? 'mean';
      return {
        provider: new CloudflareProvider({
          accountId,
          apiKey: headerCredential(configured?.apiKey, process.env.CLOUDFLARE_API_TOKEN),
          gatewayId,
          model,
          pooling,
        }),
        release: noRelease,
      };
    }
    case 'opencode':
    case 'opencode-go':
      return {
        provider: new OpenCodeProvider({
          route: route.provider,
          model: route.model,
          key: await openCodeCredential({ route: route.provider, settings, resolver: credentialResolver }),
          url: new URL(
            route.provider === 'opencode'
              ? OPENCODE_CONSOLE_EMBEDDINGS_URL
              : OPENCODE_GO_EMBEDDINGS_URL
          ),
        }),
        release: noRelease,
      };
    case 'vertex': {
      const configured = settings.providers?.vertex;
      if (configured === undefined) throw new EmbeddingsError('configuration-invalid');
      return { provider: new VertexProvider(configured), release: noRelease };
    }
    case 'gemini': {
      const configured = settings.providers?.gemini;
      return {
        provider: new GeminiProvider(
          headerCredential(configured?.apiKey, process.env.GEMINI_API_KEY),
          {
            dimensions: configured?.dimensions ?? DEFAULT_GEMINI_DIMENSIONS,
            taskFormat: configured?.taskFormat ?? DEFAULT_GEMINI_TASK_FORMAT,
          }
        ),
        release: noRelease,
      };
    }
    case 'voyage': {
      const configured = settings.providers?.voyage;
      if (!isOneOf<VoyageEmbeddingModel>(VOYAGE_EMBEDDING_MODELS, route.model))
        throw new EmbeddingsError('configuration-invalid');
      return {
        provider: new VoyageProvider({
          model: route.model,
          dimensions: configured?.dimensions ?? DEFAULT_VOYAGE_DIMENSIONS,
          key: headerCredential(configured?.apiKey, process.env.VOYAGE_API_KEY),
        }),
        release: noRelease,
      };
    }
    case 'cohere': {
      const configured = settings.providers?.cohere;
      if (!isOneOf<CohereEmbeddingModel>(COHERE_EMBEDDING_MODELS, route.model))
        throw new EmbeddingsError('configuration-invalid');
      return {
        provider: new CohereProvider({
          model: route.model,
          dimensions: configured?.dimensions ?? DEFAULT_COHERE_DIMENSIONS,
          key: headerCredential(configured?.apiKey, process.env.COHERE_API_KEY),
        }),
        release: noRelease,
      };
    }
    case 'jina': {
      const configured = settings.providers?.jina;
      if (!isOneOf<JinaEmbeddingModel>(JINA_EMBEDDING_MODELS, route.model))
        throw new EmbeddingsError('configuration-invalid');
      const model = route.model;
      return {
        provider: new JinaProvider({
          model,
          dimensions: configured?.dimensions ?? jinaDefaultDimensions(model),
          key: headerCredential(configured?.apiKey, process.env.JINA_API_KEY),
        }),
        release: noRelease,
      };
    }
    case 'dashscope': {
      const configured = settings.providers?.dashscope;
      const baseUrl = trim(configured?.baseUrl) ?? trim(process.env.DASHSCOPE_BASE_URL);
      if (baseUrl === undefined) throw new EmbeddingsError('configuration-invalid');
      return {
        provider: new DashScopeProvider({
          origin: fixedOrigin(baseUrl),
          dimensions: configured?.dimensions ?? DEFAULT_DASHSCOPE_DIMENSIONS,
          key: headerCredential(configured?.apiKey, process.env.DASHSCOPE_API_KEY),
        }),
        release: noRelease,
      };
    }
    case 'hetzner':
      return {
        provider: new HetznerProvider(
          headerCredential(settings.providers?.hetzner?.apiKey, process.env.HETZNER_INFERENCE_TOKEN)
        ),
        release: noRelease,
      };
  }
}

export const spaceForRoute = (
  route: EmbeddingRoute,
  settings?: EmbeddingSettings | undefined
): EmbeddingSpace => {
  switch (route.provider) {
    case 'local':
      return LOCAL_EMBEDDING_SPACE;
    case 'openai':
      if (!isOneOf<OpenAiEmbeddingModel>(OPENAI_EMBEDDING_MODELS, route.model))
        throw new EmbeddingsError('configuration-invalid');
      return openaiEmbeddingSpace(route.model);
    case 'gateway':
      return OPENAI_EMBEDDING_SPACE;
    case 'openrouter':
      if (!isOneOf<OpenRouterEmbeddingModel>(OPENROUTER_EMBEDDING_MODELS, route.model))
        throw new EmbeddingsError('configuration-invalid');
      return openaiEmbeddingSpace(openRouterCanonicalModel(route.model));
    case 'voyage':
      if (!isOneOf<VoyageEmbeddingModel>(VOYAGE_EMBEDDING_MODELS, route.model))
        throw new EmbeddingsError('configuration-invalid');
      return voyageEmbeddingSpace({
        model: route.model,
        dimensions: settings?.providers?.voyage?.dimensions ?? DEFAULT_VOYAGE_DIMENSIONS,
      });
    case 'cohere':
      if (!isOneOf<CohereEmbeddingModel>(COHERE_EMBEDDING_MODELS, route.model))
        throw new EmbeddingsError('configuration-invalid');
      return cohereEmbeddingSpace({
        model: route.model,
        dimensions: settings?.providers?.cohere?.dimensions ?? DEFAULT_COHERE_DIMENSIONS,
      });
    case 'jina': {
      if (!isOneOf<JinaEmbeddingModel>(JINA_EMBEDDING_MODELS, route.model))
        throw new EmbeddingsError('configuration-invalid');
      const model = route.model;
      return jinaEmbeddingSpace({
        model,
        dimensions: settings?.providers?.jina?.dimensions ?? jinaDefaultDimensions(model),
      });
    }
    case 'dashscope':
      return dashScopeEmbeddingSpace(
        settings?.providers?.dashscope?.dimensions ?? DEFAULT_DASHSCOPE_DIMENSIONS
      );
    case 'hetzner':
      return HETZNER_EMBEDDING_SPACE;
    case 'sarvam':
      return SARVAM_EMBEDDING_SPACE;
    case 'cloudflare':
      return cloudflareEmbeddingSpace(settings?.providers?.cloudflare?.pooling ?? 'mean');
    case 'vertex': {
      const configured = settings?.providers?.vertex;
      if (configured === undefined) throw new EmbeddingsError('configuration-invalid');
      return vertexEmbeddingSpace(configured);
    }
    case 'gemini':
      return geminiEmbeddingSpace({
        dimensions: settings?.providers?.gemini?.dimensions ?? DEFAULT_GEMINI_DIMENSIONS,
        taskFormat: settings?.providers?.gemini?.taskFormat ?? DEFAULT_GEMINI_TASK_FORMAT,
      });
    case 'opencode':
    case 'opencode-go':
      return opencodeEmbeddingSpace({ provider: route.provider, model: route.model, dimensions: null });
  }
};

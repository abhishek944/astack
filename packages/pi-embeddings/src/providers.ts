import { getEncoding } from 'js-tiktoken';
import { VertexProvider, vertexEmbeddingSpace } from './vertex-provider.js';
import { EmbeddingsError } from './errors.js';
import {
  EMBEDDING_DOCUMENT_PREFIX,
  EMBEDDING_FORMAT_VERSION,
  EMBEDDING_NORMALIZATION_VERSION,
  CLOUDFLARE_EMBEDDING_MODELS,
  DEFAULT_GEMINI_DIMENSIONS,
  DEFAULT_GEMINI_TASK_FORMAT,
  GEMINI_EMBEDDING_MODELS,
  GEMINI_TASK_PREFIXES,
  OPENCODE_EMBEDDING_MODELS,
  OPENCODE_GO_EMBEDDING_MODELS,
  OPENROUTER_EMBEDDING_MODELS,
  type EmbeddingContext,
  type EmbeddingRoute,
  type EmbeddingSettings,
  type EmbeddingSpace,
  type GeminiEmbeddingDimension,
  type GeminiEmbeddingTaskFormat,
  type OpenCodeEmbeddingModel,
  type OpenCodeGoEmbeddingModel,
  type OpenCodeRouteId,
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
  parseGeminiCountTokensResponse,
  parseGeminiEmbeddingResponse,
  parseOpenCodeBatchResponse,
} from './response.js';

export const OPENAI_EMBEDDING_SPACE: EmbeddingSpace = Object.freeze({
  provider: 'openai',
  model: 'text-embedding-3-small',
  revision: null,
  quantization: null,
  runtime: null,
  dimensions: 1536,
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

class OpenAiProvider implements EmbeddingsProvider {
  readonly route = 'openai' as const;
  readonly model = OPENAI_MODEL;
  readonly space: EmbeddingSpace = OPENAI_EMBEDDING_SPACE;
  readonly maxRequestInputs = OPENAI_MAX_REQUEST_INPUTS;
  readonly maxRequestTokens = OPENAI_MAX_REQUEST_TOKENS;
  readonly #encoding = getEncoding('cl100k_base');
  readonly #key: string;

  constructor(key: string) {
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
  readonly model = OPENROUTER_EMBEDDING_MODELS[0];
  readonly space: EmbeddingSpace = OPENAI_EMBEDDING_SPACE;
  readonly maxRequestInputs = OPENAI_MAX_REQUEST_INPUTS;
  readonly maxRequestTokens = OPENAI_MAX_REQUEST_TOKENS;
  readonly #encoding = getEncoding('cl100k_base');
  readonly #key: string;

  constructor(key: string) {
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
    case 'openai':
      return {
        provider: new OpenAiProvider(
          credential(settings.providers?.openai?.apiKey, process.env.OPENAI_API_KEY)
        ),
        release: noRelease,
      };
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
    case 'openrouter':
      return {
        provider: new OpenRouterProvider(
          headerCredential(settings.providers?.openrouter?.apiKey, process.env.OPENROUTER_API_KEY)
        ),
        release: noRelease,
      };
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
    case 'gateway':
    case 'openrouter':
      return OPENAI_EMBEDDING_SPACE;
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

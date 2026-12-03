import { readFileSync } from 'node:fs';
import { GdchClient, GoogleAuth, JWT } from 'google-auth-library';
import { EmbeddingsError } from './errors.js';
import { headerValueIsSafe, requestJson } from './provider-http.js';
import type { EmbeddingsProvider, PreparedInput, ProviderBatchResult } from './provider-types.js';
import { parseGeminiCountTokensResponse, parseVertexEmbeddingResponse } from './response.js';
import {
  EMBEDDING_FORMAT_VERSION,
  EMBEDDING_NORMALIZATION_VERSION,
  GEMINI_EMBEDDING_MODELS,
  GEMINI_TASK_PREFIXES,
  type EmbeddingSettings,
  type EmbeddingSpace,
} from './schemas.js';

type VertexSettings = NonNullable<NonNullable<EmbeddingSettings['providers']>['vertex']>;
// Gemini Embedding 2 shares an 8192-token window across modalities; excess input is silently truncated.
// https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/embeddings/get-multimodal-embeddings
const MAX_INPUT_TOKENS = 8192;

export const vertexEmbeddingSpace = (config: VertexSettings): EmbeddingSpace => Object.freeze({
  provider: 'vertex',
  model: GEMINI_EMBEDDING_MODELS[0],
  revision: null,
  quantization: null,
  runtime: 'vertex-ai-v1',
  dimensions: config.dimensions,
  taskFormat: config.taskFormat,
  format: EMBEDDING_FORMAT_VERSION,
  prefix: GEMINI_TASK_PREFIXES[config.taskFormat],
  normalization: EMBEDDING_NORMALIZATION_VERSION,
});

/**
 * Read an explicitly configured credential file as data. The bytes are parsed, never evaluated or
 * echoed, and a read/parse failure becomes the same fail-closed error as any other bad setting.
 */
const readCredentialFile = (file: string): Record<string, unknown> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    // Read and parse errors can quote the path or file contents; never propagate them.
    throw new EmbeddingsError('configuration-invalid');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    throw new EmbeddingsError('configuration-invalid');
  return parsed as Record<string, unknown>;
};

/**
 * Inspect only credential type metadata, including an impersonation source; never expose credentials.
 * A private-key service account is accepted only when settings name its credential file explicitly.
 */
const isAcceptedCredentialMetadata = (metadata: unknown, allowServiceAccount: boolean): boolean => {
  if (typeof metadata !== 'object' || metadata === null || !('type' in metadata)) return false;
  switch (metadata.type) {
    case 'authorized_user':
    case 'external_account':
    case 'external_account_authorized_user':
      return true;
    case 'service_account':
      return allowServiceAccount;
    case 'impersonated_service_account':
      return 'source_credentials' in metadata &&
        isAcceptedCredentialMetadata(metadata.source_credentials, allowServiceAccount);
    default:
      // The SDK treats missing/unknown types as JWT credentials too; a denylist misses nested keys.
      return false;
  }
};

/** Native Vertex transport: fixed Google hosts, explicit resource, ADC or an explicit credential file. */
export class VertexProvider implements EmbeddingsProvider {
  readonly route = 'vertex' as const;
  readonly model = GEMINI_EMBEDDING_MODELS[0];
  readonly space: EmbeddingSpace;
  readonly maxRequestInputs = 1; // embedContent contains exactly one Content.
  readonly maxRequestTokens = Number.POSITIVE_INFINITY;
  readonly #config: VertexSettings;
  readonly #auth: GoogleAuth;
  /** True when settings name the credential file, so a private-key service account is intended. */
  readonly #explicitCredentialFile: boolean;
  readonly #url: URL;
  readonly #countUrl: URL;

  constructor(config: VertexSettings) {
    this.#config = config;
    this.space = vertexEmbeddingSpace(config);
    const origin = config.location === 'global'
      ? 'https://aiplatform.googleapis.com'
      : `https://aiplatform.${config.location}.rep.googleapis.com`;
    const resource = `/v1/projects/${encodeURIComponent(config.project)}/locations/${config.location}/publishers/google/models/${this.model}`;
    this.#url = new URL(`${resource}:embedContent`, origin);
    this.#countUrl = new URL(`${resource}:countTokens`, origin);
    // An explicit project also prevents ADC discovery from invoking gcloud to infer one.
    // A configured file is read here, validated, and handed to the SDK as in-memory credentials;
    // the deprecated keyFilename option is deliberately not used.
    this.#explicitCredentialFile = config.credentialsFile !== undefined;
    const credentials = config.credentialsFile === undefined
      ? undefined
      : readCredentialFile(config.credentialsFile);
    this.#auth = new GoogleAuth({
      projectId: config.project,
      scopes: ['https://www.googleapis.com/auth/cloud-platform'],
      ...(credentials === undefined ? {} : { credentials }),
    });
  }

  async #headers(url: URL, signal: AbortSignal): Promise<Record<string, string>> {
    signal.throwIfAborted();
    let listener: (() => void) | undefined;
    const cancelled = new Promise<never>((_resolve, reject) => {
      listener = () => reject(new EmbeddingsError('cancelled'));
      signal.addEventListener('abort', listener, { once: true });
    });
    try {
      // The SDK does not expose an AbortSignal for ADC discovery/refresh. Stop waiting on cancellation;
      // any in-flight SDK refresh may finish, but cannot proceed to a model request after cancellation.
      const headers = await Promise.race([(async () => {
        const client = await this.#auth.getClient();
        if ((!this.#explicitCredentialFile && client instanceof JWT) || client instanceof GdchClient ||
            (this.#auth.jsonContent !== null &&
              !isAcceptedCredentialMetadata(this.#auth.jsonContent, this.#explicitCredentialFile)))
          throw new EmbeddingsError('configuration-invalid');
        signal.throwIfAborted();
        return client.getRequestHeaders(url);
      })(), cancelled]);
      signal.throwIfAborted();
      const authorization = headers.get('authorization');
      if (authorization === null || !authorization.startsWith('Bearer ') || !headerValueIsSafe(authorization))
        throw new EmbeddingsError('configuration-invalid');
      const result: Record<string, string> = { authorization };
      const quotaProject = headers.get('x-goog-user-project');
      if (quotaProject !== null) {
        if (!headerValueIsSafe(quotaProject)) throw new EmbeddingsError('configuration-invalid');
        result['x-goog-user-project'] = quotaProject;
      }
      return result;
    } catch {
      // SDK errors may contain sensitive request metadata. Never propagate them or infer a retry/fallback.
      throw new EmbeddingsError(signal.aborted ? 'cancelled' : 'configuration-invalid');
    } finally {
      if (listener !== undefined) signal.removeEventListener('abort', listener);
    }
  }

  async prepare(text: string, signal: AbortSignal): Promise<PreparedInput> {
    const prepared = GEMINI_TASK_PREFIXES[this.#config.taskFormat] + text;
    const response = await requestJson({
      url: this.#countUrl,
      signal,
      headers: await this.#headers(this.#countUrl, signal),
      body: { contents: [{ role: 'user', parts: [{ text: prepared }] }] },
    });
    const tokenCount = parseGeminiCountTokensResponse(response);
    if (tokenCount > MAX_INPUT_TOKENS)
      throw new EmbeddingsError('input-too-long', { knownUsage: { preparedInputTokens: tokenCount } });
    return { kind: 'text', text: prepared, tokenCount };
  }

  async embed(inputs: readonly PreparedInput[], signal: AbortSignal): Promise<ProviderBatchResult> {
    const input = inputs[0];
    if (inputs.length !== 1 || input?.kind !== 'text' || input.tokenCount === null)
      throw new EmbeddingsError('provider-response-invalid');
    const response = await requestJson({
      url: this.#url,
      signal,
      headers: await this.#headers(this.#url, signal),
      body: {
        content: { role: 'user', parts: [{ text: input.text }] },
        embedContentConfig: { outputDimensionality: this.space.dimensions },
      },
    });
    return parseVertexEmbeddingResponse({
      response,
      space: this.space,
      maxInputTokens: MAX_INPUT_TOKENS,
      preparedInputTokens: input.tokenCount,
    });
  }

  async close(): Promise<void> {
    // ADC and native fetch own no adapter-created child, timer or listener.
  }
}

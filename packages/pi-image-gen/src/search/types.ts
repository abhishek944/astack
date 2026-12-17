import type { ImageResize } from '../types/image.js';

/** Search routes never contain generation model ids or generation credentials. */
export const IMAGE_SEARCH_PROVIDERS = [
  'serper', 'brave', 'serpapi', 'openverse', 'tavily', 'parallel', 'openai-responses',
] as const;
export type ImageSearchProvider = typeof IMAGE_SEARCH_PROVIDERS[number];
export type ImageSearchRoute = { provider: ImageSearchProvider };
export type ImageSearchParallelMode = 'fast' | 'advanced';
export type ImageSearchProviderConfig = {
  apiKey?: string;
  /** parallel only: documented Images API mode. Defaults to fast. */
  mode?: ImageSearchParallelMode;
  /** Parallel candidate ceiling and default when limit is omitted (1–20). */
  maxResults?: number;
  /** Parallel geo-targeting: ISO 3166-1 alpha-2 country code. */
  location?: string;
  /** openai-responses only: Responses model used with web_search image results. */
  model?: string;
};

export type ImageSearchSettings = {
  default?: ImageSearchRoute;
  fallback?: ImageSearchRoute[];
  compare?: ImageSearchRoute[];
  /** Whole-search deadline, including fallback and downloads. Default 30 seconds; 1–120 seconds. */
  requestTimeoutMs?: number;
  /** Openverse can run without an apiKey. */
  providers?: Partial<Record<ImageSearchProvider, ImageSearchProviderConfig>>;
};

export type ImageSearchParams = {
  query: string;
  /** Up to two alternate phrasings for the same Parallel Images search. */
  additionalQueries?: string[];
  /** Optional ranking context sent only to Parallel Images. */
  objective?: string;
  limit?: number;
  /**
   * Only keep downloaded images whose detected MIME type is in this list.
   * Entries are normalized (image/jpg -> image/jpeg, image/vnd.microsoft.icon -> image/x-icon).
   */
  allowedMimeTypes?: string[];
  /** Drop downloaded images whose detected MIME type is in this list. Exclude wins over allowed. */
  excludeMimeTypes?: string[];
  /** Optional exact-sized PNG copy of validated downloads. */
  resize?: ImageResize;
  /** Download directory, relative to options.cwd; default var/pi-image-gen/search. */
  outputDir?: string;
};
export const MAX_BULK_SEARCH_ITEMS = 10;
export type ImageSearchBulkParams = Pick<ImageSearchParams, 'limit' | 'resize' | 'outputDir' | 'allowedMimeTypes' | 'excludeMimeTypes'> & {
  items: Array<Pick<ImageSearchParams, 'query' | 'additionalQueries' | 'objective'> & { id: string }>;
};
export type ImageSearchBulkEntry =
  | { id: string; status: 'success'; result: ImageSearchResult }
  | { id: string; status: 'failed' | 'cancelled'; error: string };
export type ImageSearchBulkResult = { entries: ImageSearchBulkEntry[] };
/** A rejected candidate was not downloadable, unsupported, or filtered by MIME policy. */
export type ImageSearchRejection = { imageUrl: string; reason: string };
/** Provider hints before download validation; not a usable local image yet. */
export type ImageSearchCandidate = {
  provider: ImageSearchProvider;
  imageUrl: string;
  title?: string;
  providerResultId?: string;
  thumbnailUrl?: string;
  sourcePageUrl?: string;
  width?: number;
  height?: number;
  creator?: string;
  creatorUrl?: string;
  license?: string;
  licenseUrl?: string;
  attribution?: string;
};
/** Every successful search image has a validated, saved local file. */
export type ImageSearchImage = ImageSearchCandidate & {
  path: string;
  originalPath?: string;
  mimeType: string;
  /** Measured saved-file dimensions, not the provider's width/height hints. */
  dimensions: { width: number; height: number };
};
export type ImageSearchAttempt = {
  route: ImageSearchRoute;
  status: 'success' | 'failed';
  error?: string;
};
export type ImageSearchResult = {
  query: string;
  provider: ImageSearchProvider;
  images: ImageSearchImage[];
  attempts: ImageSearchAttempt[];
  /** Failed/unsupported candidates excluded from images. */
  rejected: ImageSearchRejection[];
};
export type ImageSearchCompareEntry =
  | { route: ImageSearchRoute; status: 'success'; result: ImageSearchResult }
  | { route: ImageSearchRoute; status: 'failed' | 'cancelled'; error: string };
export type ImageSearchCompareResult = { entries: ImageSearchCompareEntry[] };
export type ImageSearchOptions = { settings: ImageSearchSettings; signal?: AbortSignal; cwd?: string };

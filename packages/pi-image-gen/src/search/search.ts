import { parseImageMimeTypeList } from '../image-mime.js';
import { RasterError, validateResize } from '../node/raster.js';
import { downloadSearchImages } from './download.js';
import { normalizeImageSearchSettings } from './config.js';
import { imageSearchErrorMessage, ImageSearchError } from './errors.js';
import { searchProvider } from './providers.js';
import { MAX_BULK_SEARCH_ITEMS, type ImageSearchBulkParams, type ImageSearchBulkResult } from './types.js';
import type {
  ImageSearchAttempt, ImageSearchCompareResult, ImageSearchOptions, ImageSearchParams,
  ImageSearchResult, ImageSearchRoute, ImageSearchSettings,
} from './types.js';

function input(params: ImageSearchParams): ImageSearchParams {
  // Use the common provider envelope: Openverse allows 200 characters;
  // Brave additionally limits queries to 50 words. Never truncate the query.
  if (!params || typeof params.query !== 'string' || !params.query.trim() ||
      params.query.trim().length > 200 || params.query.trim().split(/\s+/).length > 50) {
    throw new ImageSearchError('Image search query must contain 1–200 characters and at most 50 words.', 'input');
  }
  if (params.additionalQueries !== undefined) {
    if (!Array.isArray(params.additionalQueries) || params.additionalQueries.length < 1 || params.additionalQueries.length > 2) {
      throw new ImageSearchError('Parallel Images accepts one or two additional queries for the same search.', 'input');
    }
    for (const phrase of params.additionalQueries) {
      if (typeof phrase !== 'string' || !phrase.trim() || phrase.length > 200) {
        throw new ImageSearchError('Each additional image query must contain 1–200 characters.', 'input');
      }
    }
  }
  if (params.objective !== undefined && (typeof params.objective !== 'string' || !params.objective.trim() || params.objective.length > 5000)) {
    throw new ImageSearchError('Image search objective must contain 1–5000 characters.', 'input');
  }
  const { limit } = params;
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 20)) {
    throw new ImageSearchError('Image search limit must be an integer from 1 to 20.', 'input');
  }
  try { validateResize(params.resize); }
  catch (error) { throw new ImageSearchError(error instanceof RasterError ? error.message : 'Invalid resize.', 'input'); }
  let allowedMimeTypes: string[] | undefined;
  let excludeMimeTypes: string[] | undefined;
  try {
    allowedMimeTypes = parseImageMimeTypeList(params.allowedMimeTypes, 'allowedMimeTypes');
    excludeMimeTypes = parseImageMimeTypeList(params.excludeMimeTypes, 'excludeMimeTypes');
  } catch (error) {
    throw new ImageSearchError(error instanceof Error ? error.message : 'Invalid MIME type filter.', 'input');
  }
  if (params.outputDir !== undefined && (typeof params.outputDir !== 'string' || !params.outputDir.trim())) {
    throw new ImageSearchError('outputDir must be a nonempty directory path.', 'input');
  }
  return {
    ...params,
    query: params.query.trim(),
    ...(params.additionalQueries ? { additionalQueries: params.additionalQueries.map((phrase) => phrase.trim()) } : {}),
    ...(params.objective ? { objective: params.objective.trim() } : {}),
    ...(allowedMimeTypes !== undefined ? { allowedMimeTypes } : {}),
    ...(excludeMimeTypes !== undefined ? { excludeMimeTypes } : {}),
  };
}

async function runRoutes(
  params: ImageSearchParams,
  routes: ImageSearchRoute[],
  settings: ImageSearchSettings,
  cwd: string,
  callerSignal?: AbortSignal,
): Promise<ImageSearchResult> {
  const deadline = AbortSignal.timeout(settings.requestTimeoutMs ?? 30000);
  const signal = callerSignal ? AbortSignal.any([callerSignal, deadline]) : deadline;
  const attempts: ImageSearchAttempt[] = [];
  for (const [index, route] of routes.entries()) {
    try {
      signal.throwIfAborted();
      const images = await searchProvider(route.provider, params, settings, signal);
      attempts.push({ route, status: 'success' });
      const downloaded = await downloadSearchImages(images, params, cwd, signal);
      return { query: params.query, provider: route.provider, attempts, ...downloaded };
    } catch (error) {
      if (callerSignal?.aborted) throw new ImageSearchError('Image search was cancelled.', 'cancelled');
      if (deadline.aborted) throw new ImageSearchError('Image search exceeded its deadline. No automatic retry was made.', 'timeout');
      const failure = error instanceof ImageSearchError ? error : new ImageSearchError('Image search failed unexpectedly.', 'network');
      attempts.push({ route, status: 'failed', error: failure.message });
      if (!failure.fallbackAllowed || index === routes.length - 1) throw failure;
    }
  }
  throw new ImageSearchError('Configure pi-image-search.default before searching.', 'configuration');
}

function searchRoutes(settings: ImageSearchSettings): ImageSearchRoute[] {
  if (!settings.default) throw new ImageSearchError('Configure pi-image-search.default with a provider before searching.', 'configuration');
  return [settings.default, ...(settings.fallback ?? [])];
}

/** Search existing images and always return validated local downloads, optionally resized. */
export async function searchImages(params: ImageSearchParams, options: ImageSearchOptions): Promise<ImageSearchResult> {
  const request = input(params);
  const settings = normalizeImageSearchSettings(options.settings);
  return runRoutes(request, searchRoutes(settings), settings, options.cwd ?? process.cwd(), options.signal);
}

/** One independently timed search per item, not one merged provider ranking. */
export async function searchImagesBulk(params: ImageSearchBulkParams, options: ImageSearchOptions): Promise<ImageSearchBulkResult> {
  if (!Array.isArray(params?.items) || !params.items.length || params.items.length > MAX_BULK_SEARCH_ITEMS) {
    throw new ImageSearchError(`Bulk image search requires 1–${MAX_BULK_SEARCH_ITEMS} items.`, 'input');
  }
  // Validate the entire batch before any item can incur a charge.
  const ids = new Set<string>();
  const requests: { id: string; request: ImageSearchParams }[] = [];
  for (const item of params.items) {
    const id = typeof item?.id === 'string' ? item.id.trim() : '';
    if (!id || id.length > 128 || ids.has(id)) {
      throw new ImageSearchError('Each bulk image search item needs a unique id of 1–128 characters.', 'input');
    }
    ids.add(id);
    const request = input({
      query: item.query,
      ...(item.additionalQueries !== undefined ? { additionalQueries: item.additionalQueries } : {}),
      ...(item.objective !== undefined ? { objective: item.objective } : {}),
       ...(params.limit !== undefined ? { limit: params.limit } : {}),
       ...(params.resize !== undefined ? { resize: params.resize } : {}),
       ...(params.allowedMimeTypes !== undefined ? { allowedMimeTypes: params.allowedMimeTypes } : {}),
       ...(params.excludeMimeTypes !== undefined ? { excludeMimeTypes: params.excludeMimeTypes } : {}),
       ...(params.outputDir !== undefined ? { outputDir: params.outputDir } : {}),
    });
    requests.push({ id, request });
  }
  const settings = normalizeImageSearchSettings(options.settings);
  const routes = searchRoutes(settings);
  const cwd = options.cwd ?? process.cwd();
  const entries: ImageSearchBulkResult['entries'] = [];
  const pending = requests.entries();
  async function worker() {
    for (const [index, { id, request }] of pending) {
      if (options.signal?.aborted) {
        entries[index] = { id, status: 'cancelled', error: 'Bulk search cancelled; this item was not started.' };
        continue;
      }
      try {
        const result = await runRoutes(request, routes, settings, cwd, options.signal);
        entries[index] = { id, status: 'success', result };
      } catch (error) {
        entries[index] = { id, status: options.signal?.aborted ? 'cancelled' : 'failed', error: imageSearchErrorMessage(error) };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, requests.length) }, worker));
  return { entries };
}

/** Explicit configured comparison. Never uses default/fallback or retries a failed entry. */
export async function compareImageSearches(params: ImageSearchParams, options: ImageSearchOptions): Promise<ImageSearchCompareResult> {
  const request = input(params);
  const settings = normalizeImageSearchSettings(options.settings);
  if (!settings.compare?.length) throw new ImageSearchError('Configure pi-image-search.compare with at least one provider route before comparing.', 'configuration');
  const entries: ImageSearchCompareResult['entries'] = [];
  for (const route of settings.compare) {
    if (options.signal?.aborted) {
      entries.push({ route, status: 'cancelled', error: 'Comparison cancelled; this provider was not started.' });
      continue;
    }
    try {
      const result = await runRoutes(request, [route], settings, options.cwd ?? process.cwd(), options.signal);
      entries.push({ route, status: 'success', result });
    } catch (error) {
      entries.push({ route, status: options.signal?.aborted ? 'cancelled' : 'failed', error: imageSearchErrorMessage(error) });
    }
  }
  return { entries };
}

import { Type } from 'typebox';
import { imageResizeSchema } from '../resize-schema.js';
import { MAX_BULK_SEARCH_ITEMS } from './types.js';

const MIME_TYPE_PATTERN = '^image/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]*$';

const searchMimeType = Type.String({
  minLength: 5,
  maxLength: 127,
  pattern: MIME_TYPE_PATTERN,
});

/** Shared by desktop, Durable and MCP; each host controls its own file paths. */
export const searchProperties = {
  query: Type.String({ minLength: 1, maxLength: 200, description: 'Existing-image search query of at most 50 words. Not a generation prompt.' }),
  additionalQueries: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 200 }), {
    minItems: 1, maxItems: 2,
    description: 'Parallel Images only: alternate phrases for the same subject. One search returns a single combined list, not separate results per phrase.',
  })),
  objective: Type.Optional(Type.String({ minLength: 1, maxLength: 5000, description: 'Parallel Images only: describe the desired images to guide ranking, e.g. product photos on a white background.' })),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 20, description: 'Maximum candidates per provider. Default 5 unless a Parallel ceiling is configured. Failed, unsupported, or MIME-filtered downloads are excluded.' })),
  allowedMimeTypes: Type.Optional(Type.Array(searchMimeType, {
    minItems: 1, maxItems: 64,
    description: 'Only return downloaded images whose bytes detect as one of these image/* MIME types (for example ["image/jpeg", "image/png", "image/webp"]). Applied after downloadability checks; image/jpg normalizes to image/jpeg and image/vnd.microsoft.icon to image/x-icon.',
  })),
  excludeMimeTypes: Type.Optional(Type.Array(searchMimeType, {
    minItems: 1, maxItems: 64,
    description: 'Drop downloaded images whose bytes detect as one of these image/* MIME types. Applied after downloadability checks; if a type also appears in allowedMimeTypes, excludeMimeTypes wins.',
  })),
  resize: Type.Optional(imageResizeSchema()),
};

export const bulkSearchDescription =
  'Run independent image searches when separate result lists are requested. For three variations of one product, supply three items with unique ids. Keep the exact brand, model and variant fixed; vary the wording or view using only known facts. Each item is a separate potentially paid search via the configured default and fallbacks. Returns ordered results by id, not match probabilities. allowedMimeTypes and excludeMimeTypes apply to every item. For one combined Parallel ranking use image_search with additionalQueries instead.';

export const bulkSearchProperties = {
  items: Type.Array(Type.Object({
    id: Type.String({ minLength: 1, maxLength: 128, description: 'Unique local search identifier, e.g. exact, front or packaging. Not sent to providers.' }),
    query: searchProperties.query,
    additionalQueries: searchProperties.additionalQueries,
    objective: searchProperties.objective,
  }, { additionalProperties: false }), { minItems: 1, maxItems: MAX_BULK_SEARCH_ITEMS }),
  limit: Type.Optional(Type.Integer({
    minimum: 1, maximum: 20,
    description: 'Maximum candidates per item, not per batch. For three product queries use 5 for up to 15 candidates or 10 for up to 30. Provider caps, failed downloads and duplicates can reduce the unique count.',
  })),
  allowedMimeTypes: searchProperties.allowedMimeTypes,
  excludeMimeTypes: searchProperties.excludeMimeTypes,
  resize: searchProperties.resize,
};

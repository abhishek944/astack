import { Type } from 'typebox';
import { imageResizeSchema } from '../resize-schema.js';
import { MAX_BULK_SEARCH_ITEMS } from './types.js';

/** Shared by desktop, Durable and MCP; each host controls its own file paths. */
export const searchProperties = {
  query: Type.String({ minLength: 1, maxLength: 200, description: 'Existing-image search query of at most 50 words. Not a generation prompt.' }),
  additionalQueries: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 200 }), {
    minItems: 1, maxItems: 2,
    description: 'Parallel Images only: alternate phrases for the same subject. One search returns a single combined list, not separate results per phrase.',
  })),
  objective: Type.Optional(Type.String({ minLength: 1, maxLength: 5000, description: 'Parallel Images only: describe the desired images to guide ranking, e.g. product photos on a white background.' })),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 20, description: 'Maximum candidates per provider. Default 5 unless a Parallel ceiling is configured. Failed or unsupported downloads are excluded.' })),
  resize: Type.Optional(imageResizeSchema()),
};

export const bulkSearchDescription =
  'Search for existing images for multiple distinct subjects only when explicitly requested. Each item starts a separate, potentially paid search using pi-image-search.default and its configured fallback routes. Returns one ordered entry per id with validated local files or an error. Use image_search with additionalQueries for alternate phrases about one subject.';

export const bulkSearchProperties = {
  items: Type.Array(Type.Object({
    id: Type.String({ minLength: 1, maxLength: 128, description: 'Unique local identifier, e.g. a SKU. Not sent to search providers.' }),
    query: searchProperties.query,
    additionalQueries: searchProperties.additionalQueries,
    objective: searchProperties.objective,
  }, { additionalProperties: false }), { minItems: 1, maxItems: MAX_BULK_SEARCH_ITEMS }),
  limit: searchProperties.limit,
  resize: searchProperties.resize,
};

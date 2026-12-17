import { looksLikeSvgDocument, sniffMime } from './image-input.js';

/**
 * Formats the image-search downloader accepts. Detection comes from bytes,
 * never from a URL extension or an untrusted Content-Type header.
 */
export const IMAGE_SEARCH_MIME_TYPES = [
  'image/avif',
  'image/bmp',
  'image/gif',
  'image/heic',
  'image/heif',
  'image/jpeg',
  'image/png',
  'image/svg+xml',
  'image/tiff',
  'image/webp',
  'image/x-icon',
] as const;
export type ImageSearchMimeType = (typeof IMAGE_SEARCH_MIME_TYPES)[number];

const IMAGE_SEARCH_MIME_SET: ReadonlySet<string> = new Set(IMAGE_SEARCH_MIME_TYPES);
const IMAGE_MIME_PATTERN = /^image\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;
const MAX_MIME_FILTER_ENTRIES = 64;

const MIME_ALIASES: Readonly<Record<string, string>> = {
  'image/jpg': 'image/jpeg',
  'image/vnd.microsoft.icon': 'image/x-icon',
  'image/ico': 'image/x-icon',
  'image/icon': 'image/x-icon',
};

const MIME_EXTENSIONS: Readonly<Record<ImageSearchMimeType, string>> = {
  'image/avif': 'avif',
  'image/bmp': 'bmp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/svg+xml': 'svg',
  'image/tiff': 'tiff',
  'image/webp': 'webp',
  'image/x-icon': 'ico',
};

export function isImageSearchMimeType(value: string): value is ImageSearchMimeType {
  return IMAGE_SEARCH_MIME_SET.has(value);
}

/** Normalize a MIME filter entry; accepts any syntactically valid image/* type. */
export function normalizeImageMimeType(value: string): string | undefined {
  const normalized = value.trim().toLowerCase();
  if (!IMAGE_MIME_PATTERN.test(normalized)) return undefined;
  return MIME_ALIASES[normalized] ?? normalized;
}

/** Parse and normalize one MIME filter list before any provider request starts. */
export function parseImageMimeTypeList(
  value: unknown,
  field: 'allowedMimeTypes' | 'excludeMimeTypes',
): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_MIME_FILTER_ENTRIES) {
    throw new Error(`${field} must contain 1–${MAX_MIME_FILTER_ENTRIES} image MIME types.`);
  }
  const normalized: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') throw new Error(`${field} entries must be image MIME type strings.`);
    const mime = normalizeImageMimeType(entry);
    if (!mime) throw new Error(`${field} entries must be valid image/* MIME types.`);
    if (!normalized.includes(mime)) normalized.push(mime);
  }
  return normalized;
}

export function imageMimeExtension(mimeType: string): string {
  return isImageSearchMimeType(mimeType) ? MIME_EXTENSIONS[mimeType] : 'img';
}

/** Return a rejection reason when MIME policy excludes this actual detected format. */
export function imageMimePolicyRejection(
  mimeType: string,
  params: { allowedMimeTypes?: readonly string[]; excludeMimeTypes?: readonly string[] },
): string | undefined {
  const canonical = normalizeImageMimeType(mimeType) ?? mimeType;
  const matches = (entry: string) => (normalizeImageMimeType(entry) ?? entry) === canonical;
  if (params.excludeMimeTypes?.some(matches)) {
    return `Image MIME type ${mimeType} is excluded by excludeMimeTypes.`;
  }
  if (params.allowedMimeTypes && !params.allowedMimeTypes.some(matches)) {
    return `Image MIME type ${mimeType} is not included in allowedMimeTypes.`;
  }
  return undefined;
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  let value = '';
  for (let index = 0; index < length; index++) value += String.fromCharCode(bytes[offset + index]!);
  return value;
}

function isoBrandMime(brand: string): ImageSearchMimeType | undefined {
  switch (brand) {
    case 'avif':
    case 'avis':
      return 'image/avif';
    case 'heic':
    case 'heix':
    case 'hevc':
    case 'hevx':
      return 'image/heic';
    case 'heif':
    case 'mif1':
    case 'msf1':
      return 'image/heif';
    default:
      return undefined;
  }
}

function sniffIsoBmffMime(bytes: Uint8Array): ImageSearchMimeType | undefined {
  if (bytes.length < 12 || bytes[4] !== 0x66 || bytes[5] !== 0x74 || bytes[6] !== 0x79 || bytes[7] !== 0x70) {
    return undefined;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const boxSize = view.getUint32(0, false);
  const end = boxSize === 0 ? bytes.length : Math.min(boxSize, bytes.length);
  if (end < 12) return undefined;
  const major = ascii(bytes, 8, 4);
  const compatible: string[] = [];
  for (let offset = 16; offset + 4 <= end; offset += 4) compatible.push(ascii(bytes, offset, 4));
  if ((major === 'mif1' || major === 'msf1' || major === 'heif') &&
      compatible.some((brand) => brand === 'avif' || brand === 'avis')) {
    return 'image/avif';
  }
  return isoBrandMime(major) ?? (compatible.some((brand) => brand === 'avif' || brand === 'avis') ? 'image/avif' : undefined);
}

/** Detect any search-supported image format from the downloaded bytes. */
export function sniffSearchImageMime(bytes: Uint8Array): ImageSearchMimeType | undefined {
  const iso = sniffIsoBmffMime(bytes);
  if (iso) return iso;
  const binary = sniffMime(bytes);
  if (binary && isImageSearchMimeType(binary)) return binary;
  if (bytes.length >= 4 && bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x01 && bytes[3] === 0x00) {
    return 'image/x-icon';
  }
  if (looksLikeSvgDocument(bytes)) return 'image/svg+xml';
  return undefined;
}

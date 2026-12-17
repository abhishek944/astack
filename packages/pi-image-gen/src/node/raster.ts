import sharp from 'sharp';
import { MAX_IMAGE_BYTES } from '../image-input.js';
import { sniffSearchImageMime, type ImageSearchMimeType } from '../image-mime.js';
import type { ImageResize } from '../types/image.js';

export const MAX_RASTER_PIXELS = 40_000_000;
export const MAX_RESIZE_EDGE = 8192;

const SHARP_FORMAT_MIME: Readonly<Record<string, readonly ImageSearchMimeType[]>> = {
  jpeg: ['image/jpeg'],
  png: ['image/png'],
  webp: ['image/webp'],
  gif: ['image/gif'],
  tiff: ['image/tiff'],
  svg: ['image/svg+xml'],
  heif: ['image/avif', 'image/heic', 'image/heif'],
  avif: ['image/avif', 'image/heic', 'image/heif'],
};

export type InspectedRaster = {
  mimeType: ImageSearchMimeType;
  width: number;
  height: number;
  /** Animated or multi-page input is preserved unchanged and cannot be resized. */
  animated: boolean;
};

/** Local policy errors only; decoder errors must never expose source URLs or bytes. */
export class RasterError extends Error {}

export function validateResize(value: unknown): asserts value is ImageResize | undefined {
  if (value === undefined) return;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new RasterError('resize must be an object.');
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some((key) => !['width', 'height', 'fit'].includes(key)) ||
      !Number.isInteger(record.width) || !Number.isInteger(record.height) ||
      (record.width as number) < 1 || (record.height as number) < 1 ||
      (record.width as number) > MAX_RESIZE_EDGE || (record.height as number) > MAX_RESIZE_EDGE ||
      (record.width as number) * (record.height as number) > MAX_RASTER_PIXELS ||
      (record.fit !== undefined && record.fit !== 'contain' && record.fit !== 'cover')) {
    throw new RasterError('resize requires width/height from 1–8192, at most 40 million pixels, and fit contain or cover.');
  }
}

/**
 * Check that downloaded bytes are a supported, complete image. Formats decoded
 * by Sharp are fully decoded; BMP and ICO are validated from their headers and
 * preserved as originals. Animation is preserved and flagged for resize policy.
 */
export async function inspectRaster(bytes: Uint8Array): Promise<InspectedRaster> {
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) throw new RasterError('Image exceeds the 20 MiB byte limit or is empty.');
  const detected = sniffSearchImageMime(bytes);
  if (!detected) {
    throw new RasterError('Unsupported image format. Supported image types are JPEG, PNG, WebP, GIF, TIFF, HEIF/HEIC, AVIF, SVG, BMP and ICO.');
  }
  if (detected === 'image/bmp') {
    const dimensions = inspectBmp(bytes);
    return { mimeType: detected, ...dimensions, animated: false };
  }
  if (detected === 'image/x-icon') {
    const dimensions = inspectIco(bytes);
    return { mimeType: detected, ...dimensions, animated: false };
  }
  try {
    const image = sharp(bytes, { limitInputPixels: MAX_RASTER_PIXELS, failOn: 'warning' });
    const metadata = await image.metadata();
    if (!metadata.width || !metadata.height || metadata.width * metadata.height > MAX_RASTER_PIXELS) {
      throw new RasterError('Image dimensions are missing or exceed 40 million pixels.');
    }
    const expected = metadata.format ? SHARP_FORMAT_MIME[metadata.format] : undefined;
    if (!expected?.includes(detected)) throw new RasterError('Image format does not match its bytes.');
    const animated = (metadata.pages ?? 1) > 1 || (detected === 'image/png' && hasAnimationControl(bytes));
    await image.stats();
    return { mimeType: detected, width: metadata.width, height: metadata.height, animated };
  } catch (error) {
    if (error instanceof RasterError) throw error;
    throw new RasterError('Image could not be fully decoded within the supported raster limits.');
  }
}

function inspectBmp(bytes: Uint8Array): { width: number; height: number } {
  if (bytes.length < 26) throw new RasterError('BMP header is truncated.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const pixelOffset = view.getUint32(10, true);
  const headerSize = view.getUint32(14, true);
  if (headerSize < 12 || 14 + headerSize > bytes.length) {
    throw new RasterError('BMP header is invalid or truncated.');
  }
  let width: number;
  let rawHeight: number;
  if (headerSize === 12) {
    width = view.getUint16(18, true);
    rawHeight = view.getUint16(20, true);
  } else {
    if (bytes.length < 54) throw new RasterError('BMP header is truncated.');
    width = view.getInt32(18, true);
    rawHeight = view.getInt32(22, true);
  }
  const height = Math.abs(rawHeight);
  if (width <= 0 || height <= 0 || width * height > MAX_RASTER_PIXELS) {
    throw new RasterError('Image dimensions are missing or exceed 40 million pixels.');
  }
  if (pixelOffset < 14 + headerSize || pixelOffset > bytes.length) {
    throw new RasterError('BMP pixel data is truncated.');
  }
  return { width, height };
}

function inspectIco(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint16(4, true);
  const directoryEnd = 6 + count * 16;
  if (count < 1 || count > 256 || directoryEnd > bytes.length) {
    throw new RasterError('ICO directory is invalid or truncated.');
  }
  let width = 0;
  let height = 0;
  let largestArea = 0;
  for (let index = 0; index < count; index++) {
    const offset = 6 + index * 16;
    const entryWidth = bytes[offset] === 0 ? 256 : bytes[offset]!;
    const entryHeight = bytes[offset + 1] === 0 ? 256 : bytes[offset + 1]!;
    const size = view.getUint32(offset + 8, true);
    const imageOffset = view.getUint32(offset + 12, true);
    if (size < 1 || imageOffset < directoryEnd || imageOffset + size > bytes.length) {
      throw new RasterError('ICO image data is truncated.');
    }
    const area = entryWidth * entryHeight;
    if (area > largestArea) {
      largestArea = area;
      width = entryWidth;
      height = entryHeight;
    }
  }
  if (!width || !height || width * height > MAX_RASTER_PIXELS) {
    throw new RasterError('Image dimensions are missing or exceed 40 million pixels.');
  }
  return { width, height };
}

/** libvips may expose only APNG's first frame, so inspect PNG's animation control chunk. */
function hasAnimationControl(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset);
    if (offset + 12 + length > bytes.length) return false; // Full decoder handles malformed chunks.
    if (bytes[offset + 4] === 0x61 && bytes[offset + 5] === 0x63 &&
        bytes[offset + 6] === 0x54 && bytes[offset + 7] === 0x4c) return true; // acTL
    offset += 12 + length;
  }
  return false;
}

/** Exact-sized PNG derivative; contain pads transparently, cover explicitly crops. */
export async function resizeRaster(bytes: Uint8Array, resize: ImageResize): Promise<{
  bytes: Uint8Array; mimeType: string; width: number; height: number;
}> {
  validateResize(resize);
  const inspected = await inspectRaster(bytes);
  if (inspected.animated) throw new RasterError('Animated or multi-page images cannot be resized.');
  if (inspected.mimeType === 'image/bmp' || inspected.mimeType === 'image/x-icon') {
    throw new RasterError('BMP and ICO images cannot be resized.');
  }
  try {
    const { data, info } = await sharp(bytes, { limitInputPixels: MAX_RASTER_PIXELS, failOn: 'warning' })
      .autoOrient()
      .resize({ width: resize.width, height: resize.height, fit: resize.fit ?? 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png().toBuffer({ resolveWithObject: true });
    if (info.width !== resize.width || info.height !== resize.height || data.length > MAX_IMAGE_BYTES) {
      throw new RasterError('Resized image exceeds the 20 MiB limit or does not match the requested dimensions.');
    }
    return { bytes: data, mimeType: 'image/png', width: info.width, height: info.height };
  } catch (error) {
    if (error instanceof RasterError) throw error;
    throw new RasterError('Image resizing failed.');
  }
}

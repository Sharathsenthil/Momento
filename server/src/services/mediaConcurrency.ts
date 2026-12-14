import fsp from 'fs/promises';
import path from 'path';
import heicDecode from 'heic-decode';
import sharp from 'sharp';
import { env } from '../config/env.js';

// Disable libvips operation cache and limit internal thread pool to prevent native RSS bloat on 512 MB hosts
sharp.cache(false);
sharp.concurrency(1);

const MAX_MEDIA_SLOTS = env.NODE_ENV === 'production' ? 1 : 2;
let activeSlots = 0;
const waitQueue: Array<() => void> = [];

/**
 * Limits concurrent heavy image/video processing (Sharp / FFmpeg / HEIC) across both
 * background sync and HTTP media proxy routes so memory stays bounded.
 */
export async function runWithMediaSlot<T>(task: () => Promise<T>): Promise<T> {
  if (activeSlots >= MAX_MEDIA_SLOTS) {
    await new Promise<void>((resolve) => {
      waitQueue.push(resolve);
    });
  }
  activeSlots += 1;
  try {
    return await task();
  } finally {
    activeSlots -= 1;
    const next = waitQueue.shift();
    if (next) next();
  }
}

const MAX_THUMB_SLOTS = env.NODE_ENV === 'production' ? 4 : 6;
let activeThumbSlots = 0;
const thumbWaitQueue: Array<() => void> = [];

const MAX_BG_WEBP_SLOTS = 2;
const MAX_BG_WEBP_QUEUE = 12;
let activeBgWebpSlots = 0;
const bgWebpQueue: Array<() => void> = [];

/**
 * Bounds background WebP disk-cache writes after a thumbnail buffer has already been sent,
 * dropping excess writes when the queue is full so a 512 MB host never OOMs under burst load.
 */
export async function runWithBgWebpSlot(task: () => Promise<boolean>): Promise<boolean> {
  if (activeBgWebpSlots >= MAX_BG_WEBP_SLOTS) {
    if (bgWebpQueue.length >= MAX_BG_WEBP_QUEUE) return false;
    await new Promise<void>((resolve) => {
      bgWebpQueue.push(resolve);
    });
  } else {
    activeBgWebpSlots += 1;
  }
  try {
    return await task();
  } finally {
    const next = bgWebpQueue.shift();
    if (next) next();
    else activeBgWebpSlots -= 1;
  }
}

/**
 * Bounds concurrent cold thumbnail generation (Drive CDN fetch + small WebP encode). Without a
 * bound, a first-time scroll over a wiped cache fired hundreds of simultaneous Drive requests.
 * Returns null without running the task when `isAborted()` is true once a slot is acquired, so
 * tiles the user already scrolled past cost nothing.
 */
export async function runWithThumbSlot<T>(
  task: () => Promise<T>,
  isAborted: () => boolean = () => false,
): Promise<T | null> {
  if (activeThumbSlots >= MAX_THUMB_SLOTS) {
    await new Promise<void>((resolve) => {
      thumbWaitQueue.push(resolve);
    });
  } else {
    activeThumbSlots += 1;
  }
  // When woken from the queue the releasing task handed its slot over (count unchanged).
  try {
    if (isAborted()) return null;
    return await task();
  } finally {
    const next = thumbWaitQueue.shift();
    if (next) next();
    else activeThumbSlots -= 1;
  }
}

function looksLikeHeifOrHeic(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  if (buf.subarray(4, 8).toString('ascii') !== 'ftyp') return false;
  const brand = buf.subarray(8, 12).toString('ascii').toLowerCase();
  return (
    brand === 'heic' ||
    brand === 'heix' ||
    brand === 'hevc' ||
    brand === 'hevx' ||
    brand === 'mif1' ||
    brand === 'msf1' ||
    brand === 'heif'
  );
}

/**
 * Converts an image file or buffer to a resized WebP written atomically to targetPath.
 * Falls back to heic-decode when prebuilt Sharp lacks HEVC/HEIC codec support.
 */
export async function convertImageToWebpFile(params: {
  source: string | Buffer;
  targetPath: string;
  maxSize: number;
  quality: number;
}): Promise<{ width?: number; height?: number }> {
  const { source, targetPath, maxSize, quality } = params;
  await fsp.mkdir(path.dirname(targetPath), { recursive: true });
  const tempPath = `${targetPath}.${process.pid}.${Date.now()}.tmp.webp`;

  try {
    try {
      const pipeline = sharp(source, {
        failOn: 'none',
        limitInputPixels: 100_000_000,
      }).rotate();
      const meta = await pipeline.metadata();
      await pipeline
        .resize(maxSize, maxSize, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality })
        .toFile(tempPath);
      await fsp.rename(tempPath, targetPath);
      return { width: meta.width, height: meta.height };
    } catch (sharpErr) {
      const buf = typeof source === 'string' ? await fsp.readFile(source) : source;
      if (buf.byteLength > 12 * 1024 * 1024 || !looksLikeHeifOrHeic(buf)) {
        throw sharpErr;
      }
      const decoded = await heicDecode({ buffer: buf });
      if (
        !decoded ||
        !decoded.width ||
        !decoded.height ||
        !decoded.data?.length ||
        decoded.width * decoded.height > 16_000_000
      ) {
        throw sharpErr;
      }
      const rawBuf = Buffer.from(
        decoded.data.buffer,
        decoded.data.byteOffset,
        decoded.data.byteLength,
      );
      await sharp(rawBuf, {
        raw: { width: decoded.width, height: decoded.height, channels: 4 },
        limitInputPixels: 100_000_000,
      })
        .resize(maxSize, maxSize, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality })
        .toFile(tempPath);
      await fsp.rename(tempPath, targetPath);
      return { width: decoded.width, height: decoded.height };
    }
  } catch (err) {
    await fsp.rm(tempPath, { force: true }).catch(() => undefined);
    throw err;
  }
}

export { sharp };

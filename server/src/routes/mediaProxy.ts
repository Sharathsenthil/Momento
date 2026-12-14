import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { pipeline } from 'stream/promises';
import mongoose from 'mongoose';
import { Router } from 'express';
import type { drive_v3 } from '@googleapis/drive';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/security.js';
import { MediaFile } from '../models/MediaFile.js';
import { getCachedDriveClient, getDriveClientForAccount, withRetry } from '../services/driveClient.js';
import {
  convertImageToWebpFile,
  runWithBgWebpSlot,
  runWithMediaSlot,
  runWithThumbSlot,
} from '../services/mediaConcurrency.js';
import { transcodeVideoForBrowser } from '../services/metadataExtractor.js';
import { canUserAccessMedia } from '../services/spaceAccess.js';

const router = Router();
const inflightCacheWrites = new Map<string, Promise<boolean>>();
const compatVideoErrors = new Map<string, string>();

function getCompatVideoPath(userId: unknown, mediaId: unknown): string {
  return path.resolve(
    env.THUMBNAIL_CACHE_DIR,
    String(userId),
    'videos',
    `${String(mediaId)}.mp4`,
  );
}

const MEDIA_PROXY_FIELDS =
  '_id userId googleAccountId driveFileId fileName mimeType mediaType fileExtension thumbnailPath driveThumbnailLink folderIds';

type ProxyMediaLean = {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  googleAccountId: mongoose.Types.ObjectId;
  driveFileId: string;
  fileName: string;
  mimeType: string;
  mediaType: 'image' | 'video';
  fileExtension: string;
  thumbnailPath?: string;
  driveThumbnailLink?: string;
  folderIds: mongoose.Types.ObjectId[];
};

function startCompatVideoTranscode(params: {
  media: ProxyMediaLean;
  drive: drive_v3.Drive;
  compatVideoPath: string;
}): Promise<boolean> {
  const { media, drive, compatVideoPath } = params;
  const key = `video-compat:${String(media._id)}`;
  const existing = inflightCacheWrites.get(key);
  if (existing) return existing;

  compatVideoErrors.delete(String(media._id));
  const safeExt = (media.fileExtension || 'mp4').replace(/[^a-z0-9]/gi, '') || 'mp4';

  return runDeduplicatedCacheTask(key, () =>
    runWithMediaSlot(async () => {
      const tempSrc = path.resolve(
        env.TEMP_MEDIA_DIR,
        String(media.userId),
        `video-${String(media._id)}-${Date.now()}.${safeExt}`,
      );
      try {
        await streamDriveFileToTemp(drive, media.driveFileId, tempSrc);
        await transcodeVideoForBrowser(tempSrc, compatVideoPath);
        return true;
      } catch (err) {
        const msg = (err as Error)?.message || 'Video transcoding failed';
        console.error(`[mediaProxy] compat video failed for ${String(media._id)}:`, msg);
        compatVideoErrors.set(String(media._id), msg);
        return false;
      } finally {
        await fsp.rm(tempSrc, { force: true }).catch(() => undefined);
      }
    }),
  );
}

async function atomicConvertToWebp(
  source: string | Buffer,
  targetPath: string,
  maxSize: number,
  quality: number,
): Promise<void> {
  await convertImageToWebpFile({ source, targetPath, maxSize, quality });
}

async function streamDriveFileToTemp(
  drive: drive_v3.Drive,
  fileId: string,
  tempPath: string,
): Promise<void> {
  await fsp.mkdir(path.dirname(tempPath), { recursive: true });
  const driveRes = await withRetry(() =>
    drive.files.get(
      { fileId, alt: 'media', supportsAllDrives: true },
      { responseType: 'stream' },
    ),
  );
  await pipeline(driveRes.data as NodeJS.ReadableStream, fs.createWriteStream(tempPath));
}

async function runDeduplicatedCacheTask(
  cacheKey: string,
  task: () => Promise<boolean>,
): Promise<boolean> {
  const existing = inflightCacheWrites.get(cacheKey);
  if (existing) return existing;
  const promise = task().finally(() => {
    inflightCacheWrites.delete(cacheKey);
  });
  inflightCacheWrites.set(cacheKey, promise);
  return promise;
}

function buildSizedDriveThumbUrl(rawUrl: string, size: number): string {
  if (/=s\d+[^/?#]*$/i.test(rawUrl)) {
    return rawUrl.replace(/=s\d+[^/?#]*$/i, `=s${size}`);
  }
  if (/([?&])sz=w\d+/i.test(rawUrl)) {
    return rawUrl.replace(/([?&])sz=w\d+/i, `$1sz=w${size}`);
  }
  return rawUrl;
}

async function fetchSizedDriveThumbnail(params: {
  media: ProxyMediaLean;
  drive: drive_v3.Drive;
  oauth2Client: Awaited<ReturnType<typeof getDriveClientForAccount>>['oauth2Client'];
  size: number;
}): Promise<{ buffer: Buffer; contentType: string } | null> {
  const { media, drive, oauth2Client, size } = params;
  const tokenRes = await oauth2Client.getAccessToken().catch(() => ({ token: undefined }));
  const authHeaders: Record<string, string> = tokenRes.token
    ? { Authorization: `Bearer ${tokenRes.token}` }
    : {};

  const isImageResponse = (res: Response | null): res is Response => {
    if (!res || !res.ok) return false;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    return !ct.startsWith('text/') && !ct.includes('json');
  };

  const fetchWithOptionalAuth = async (url: string): Promise<Response | null> => {
    const authed = await fetch(url, {
      headers: authHeaders,
      signal: AbortSignal.timeout(12_000),
    }).catch(() => null);
    if (isImageResponse(authed)) return authed;
    if (tokenRes.token) {
      const unauthed = await fetch(url, {
        signal: AbortSignal.timeout(12_000),
      }).catch(() => null);
      if (isImageResponse(unauthed)) return unauthed;
    }
    return null;
  };

  const tryFetch = async (baseLink: string): Promise<Response | null> => {
    const sizedUrl = buildSizedDriveThumbUrl(baseLink, size);
    const sizedRes = await fetchWithOptionalAuth(sizedUrl);
    if (sizedRes) return sizedRes;
    // Only fall back to default small size when fetching a grid thumbnail, not HD view
    if (size <= 480 && sizedUrl !== baseLink) {
      return fetchWithOptionalAuth(baseLink);
    }
    return null;
  };

  let res = media.driveThumbnailLink ? await tryFetch(media.driveThumbnailLink) : null;

  if (!res) {
    const metaRes = await withRetry(() =>
      drive.files.get({
        fileId: media.driveFileId,
        fields: 'thumbnailLink',
        supportsAllDrives: true,
      }),
    ).catch(() => null);
    const freshLink = metaRes?.data?.thumbnailLink || undefined;
    if (freshLink) {
      if (freshLink !== media.driveThumbnailLink) {
        await MediaFile.updateOne(
          { _id: media._id },
          { $set: { driveThumbnailLink: freshLink } },
        ).catch(() => undefined);
      }
      res = await tryFetch(freshLink);
    }
  }

  if (!res) return null;
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length === 0) return null;
  return {
    buffer,
    contentType: res.headers.get('content-type') || 'image/jpeg',
  };
}

async function atomicWriteRawWebp(data: Buffer, targetPath: string): Promise<void> {
  await fsp.mkdir(path.dirname(targetPath), { recursive: true });
  const tempPath = `${targetPath}.${process.pid}.${Date.now()}.tmp.webp`;
  await fsp.writeFile(tempPath, data);
  await fsp.rename(tempPath, targetPath);
}

async function persistPreviewBufferAsWebp(
  buf: Buffer,
  targetPath: string,
  maxSize: number,
  quality: number,
): Promise<boolean> {
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF') {
    await atomicWriteRawWebp(buf, targetPath);
    return true;
  }
  // Tiny grid thumbnails are already bounded by the thumbnail slot; do not queue them behind
  // multi-minute video transcodes holding the heavy media slot.
  if (maxSize <= 480 && buf.length <= 1_500_000) {
    await atomicConvertToWebp(buf, targetPath, maxSize, quality);
    return true;
  }
  await runWithMediaSlot(() => atomicConvertToWebp(buf, targetPath, maxSize, quality));
  return true;
}

router.use(requireAuth);

router.get('/:id/thumbnail', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError(404, 'MEDIA_NOT_FOUND', 'Media not found');
    }
    const media = await MediaFile.findById(req.params.id).select(MEDIA_PROXY_FIELDS).lean<ProxyMediaLean>();

    if (!media || !(await canUserAccessMedia(req.user!.id, media))) {
      throw new AppError(404, 'MEDIA_NOT_FOUND', 'Media not found');
    }

    const ownerUserId = String(media.userId);
    const expectedThumbPath = path.resolve(
      env.THUMBNAIL_CACHE_DIR,
      ownerUserId,
      `${String(media._id)}.webp`,
    );
    const candidatePaths = Array.from(
      new Set([
        expectedThumbPath,
        ...(media.thumbnailPath ? [path.resolve(media.thumbnailPath)] : []),
      ]),
    );

    for (const candidate of candidatePaths) {
      try {
        const st = await fsp.stat(candidate);
        if (!st.isFile() || st.size === 0) {
          await fsp.rm(candidate, { force: true }).catch(() => undefined);
          continue;
        }
        res.setHeader('Content-Type', 'image/webp');
        res.setHeader('Cache-Control', 'private, max-age=604800, immutable');
        res.sendFile(candidate);
        return;
      } catch {
        // Check next candidate
      }
    }

    let aborted = false;
    res.on('close', () => {
      if (!res.writableFinished) aborted = true;
    });

    const generated = await runWithThumbSlot(async () => {
      const client = await getCachedDriveClient(media.googleAccountId, media.userId);
      if (!client) {
        throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Associated Google account not found');
      }
      const { drive, oauth2Client } = client;

      const driveThumb = await fetchSizedDriveThumbnail({
        media,
        drive,
        oauth2Client,
        size: 480,
      });

      if (driveThumb) {
        void runDeduplicatedCacheTask(`thumb:${String(media._id)}`, () =>
          runWithBgWebpSlot(async () => {
            try {
              return await persistPreviewBufferAsWebp(driveThumb.buffer, expectedThumbPath, 480, 80);
            } catch {
              return false;
            }
          }),
        );
        return { kind: 'buffer', buffer: driveThumb.buffer, contentType: driveThumb.contentType } as const;
      }

      // Last resort for images: stream from Drive to temp file under bounded concurrency
      if (media.mediaType === 'image') {
        const wrote = await runDeduplicatedCacheTask(`thumb-raw:${String(media._id)}`, async () => {
          if (aborted) return false;
          return runWithMediaSlot(async () => {
            const tempSrc = path.resolve(
              env.TEMP_MEDIA_DIR,
              ownerUserId,
              `thumb-${String(media._id)}-${Date.now()}.tmp`,
            );
            try {
              await streamDriveFileToTemp(drive, media.driveFileId, tempSrc);
              await atomicConvertToWebp(tempSrc, expectedThumbPath, 480, 80);
              return true;
            } catch (err) {
              console.error(`[mediaProxy] raw thumb failed for ${String(media._id)}:`, (err as Error)?.message || err);
              return false;
            } finally {
              await fsp.rm(tempSrc, { force: true }).catch(() => undefined);
            }
          });
        });
        if (wrote) return { kind: 'file' } as const;
      }
      return { kind: 'none' } as const;
    }, () => aborted);

    // Client disconnected (tile scrolled out of view) before generation started
    if (generated === null || aborted) return;

    if (generated.kind === 'file') {
      res.setHeader('Content-Type', 'image/webp');
      res.setHeader('Cache-Control', 'private, max-age=604800, immutable');
      res.sendFile(expectedThumbPath);
      return;
    }
    if (generated.kind === 'buffer') {
      res.setHeader('Content-Type', generated.contentType);
      res.setHeader('Cache-Control', 'private, max-age=604800');
      res.send(generated.buffer);
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    res.status(404).json({ error: { code: 'THUMBNAIL_UNAVAILABLE', message: 'Thumbnail unavailable' } });
  } catch (err) {
    console.error(`[mediaProxy] thumbnail error for ${req.params.id}:`, (err as Error)?.message || err);
    next(err);
  }
});

router.get('/:id/compat-status', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError(404, 'MEDIA_NOT_FOUND', 'Media not found');
    }
    const media = await MediaFile.findById(req.params.id).select(MEDIA_PROXY_FIELDS).lean<ProxyMediaLean>();
    if (!media || media.mediaType !== 'video' || !(await canUserAccessMedia(req.user!.id, media))) {
      throw new AppError(404, 'MEDIA_NOT_FOUND', 'Media not found');
    }

    const compatVideoPath = getCompatVideoPath(media.userId, media._id);
    try {
      await fsp.access(compatVideoPath);
      res.json({ status: 'ready' });
      return;
    } catch {
      // Not cached yet
    }

    const mediaIdStr = String(media._id);
    const key = `video-compat:${mediaIdStr}`;

    if (inflightCacheWrites.has(key)) {
      res.json({ status: 'processing' });
      return;
    }

    const lastError = compatVideoErrors.get(mediaIdStr);
    if (lastError) {
      compatVideoErrors.delete(mediaIdStr);
      res.json({ status: 'failed', error: lastError });
      return;
    }

    const client = await getCachedDriveClient(media.googleAccountId, media.userId);
    if (!client) {
      throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Associated Google account not found');
    }
    const { drive } = client;
    void startCompatVideoTranscode({ media, drive, compatVideoPath });
    res.json({ status: 'processing' });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/content', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError(404, 'MEDIA_NOT_FOUND', 'Media not found');
    }
    const media = await MediaFile.findById(req.params.id).select(MEDIA_PROXY_FIELDS).lean<ProxyMediaLean>();
    if (!media || !(await canUserAccessMedia(req.user!.id, media))) {
      throw new AppError(404, 'MEDIA_NOT_FOUND', 'Media not found');
    }

    // Set when the browser cancels the request (user swiped past / closed the viewer)
    let aborted = false;
    res.on('close', () => {
      if (!res.writableFinished) aborted = true;
    });

    const isViewMode = req.query.mode === 'view' && req.query.download !== '1';
    const isCompatVideo = req.query.mode === 'compat' && req.query.download !== '1';
    const previewPath = path.resolve(
      env.THUMBNAIL_CACHE_DIR,
      String(media.userId),
      'previews',
      `${String(media._id)}.webp`,
    );
    const compatVideoPath = getCompatVideoPath(media.userId, media._id);

    if (isViewMode && media.mediaType === 'image') {
      try {
        await fsp.access(previewPath);
        res.setHeader('Content-Type', 'image/webp');
        res.setHeader('Cache-Control', 'private, max-age=604800, immutable');
        res.sendFile(previewPath);
        return;
      } catch {
        // Cache miss: generate cached 1600px view-resolution WebP below
      }
    }

    if (isCompatVideo && media.mediaType === 'video') {
      try {
        await fsp.access(compatVideoPath);
        res.setHeader('Content-Type', 'video/mp4');
        res.setHeader('Cache-Control', 'private, max-age=604800, immutable');
        res.sendFile(compatVideoPath);
        return;
      } catch {
        // Cache miss: transcode to H.264/AAC MP4 below
      }
    }

    const client = await getCachedDriveClient(media.googleAccountId, media.userId);
    if (!client) {
      throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Associated Google account not found');
    }
    const { drive, oauth2Client } = client;
    const rangeHeader = req.get('range');
    const isDownload = req.query.download === '1';

    if (isViewMode && media.mediaType === 'image') {
      // Fast path: fetch pre-scaled 1600px image from Google Drive CDN (~200KB instead of 10-25MB original)
      // Bounded + abort-aware: previews for slides the user already swiped past are skipped
      // instead of queueing ahead of the photo currently on screen.
      const cdnPreview = await runWithThumbSlot(
        () =>
          fetchSizedDriveThumbnail({
            media,
            drive,
            oauth2Client,
            size: 1600,
          }),
        () => aborted,
      );
      if (aborted) return;

      if (cdnPreview) {
        const wrote = await runDeduplicatedCacheTask(`view:${String(media._id)}`, async () => {
          try {
            return await persistPreviewBufferAsWebp(cdnPreview.buffer, previewPath, 1600, 85);
          } catch {
            return false;
          }
        });
        if (wrote) {
          res.setHeader('Content-Type', 'image/webp');
          res.setHeader('Cache-Control', 'private, max-age=604800');
          res.sendFile(previewPath);
          return;
        }
        res.setHeader('Content-Type', cdnPreview.contentType);
        res.setHeader('Cache-Control', 'private, max-age=86400');
        res.send(cdnPreview.buffer);
        return;
      }

      // Fallback when Drive CDN thumbnail is unavailable: stream original to disk and resize
      const wrote = await runDeduplicatedCacheTask(`view:${String(media._id)}`, async () => {
        if (aborted) return false;
        return runWithMediaSlot(async () => {
          const tempSrc = path.resolve(
            env.TEMP_MEDIA_DIR,
            String(media.userId),
            `view-${String(media._id)}-${Date.now()}.tmp`,
          );
          try {
            await streamDriveFileToTemp(drive, media.driveFileId, tempSrc);
            await atomicConvertToWebp(tempSrc, previewPath, 1600, 85);
            return true;
          } catch {
            return false;
          } finally {
            await fsp.rm(tempSrc, { force: true }).catch(() => undefined);
          }
        });
      });

      if (wrote) {
        res.setHeader('Content-Type', 'image/webp');
        res.setHeader('Cache-Control', 'private, max-age=604800');
        res.sendFile(previewPath);
        return;
      }
      if (aborted) return;
      // If sharp conversion failed (e.g. RAW format), fall through to streaming proxy below
    }

    if (isCompatVideo && media.mediaType === 'video') {
      const wrote = await startCompatVideoTranscode({ media, drive, compatVideoPath });
      if (wrote) {
        res.setHeader('Content-Type', 'video/mp4');
        res.setHeader('Cache-Control', 'private, max-age=604800');
        res.sendFile(compatVideoPath);
        return;
      }
      res.status(422).json({
        error: {
          code: 'VIDEO_TRANSCODE_FAILED',
          message: 'Unable to convert video for browser playback',
        },
      });
      return;
    }

    const driveRes = await withRetry(() =>
      drive.files.get(
        { fileId: media.driveFileId, alt: 'media', supportsAllDrives: true },
        {
          responseType: 'stream',
          headers: rangeHeader ? { Range: rangeHeader } : undefined,
        },
      ),
    );

    res.status(rangeHeader ? 206 : 200);
    res.setHeader('Content-Type', media.mimeType || 'application/octet-stream');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=3600');

    const contentLength = driveRes.headers['content-length'];
    const contentRange = driveRes.headers['content-range'];
    if (contentLength) res.setHeader('Content-Length', contentLength);
    if (contentRange) res.setHeader('Content-Range', contentRange);

    if (isDownload) {
      const safeName = media.fileName.replace(/["\r\n]/g, '_');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    }

    const upstream = driveRes.data as NodeJS.ReadableStream & { destroy?: () => void };
    upstream.on('error', (streamErr) => {
      if (!res.headersSent) {
        next(streamErr);
      } else {
        res.end();
      }
    });
    res.on('close', () => {
      if (typeof upstream.destroy === 'function') {
        upstream.destroy();
      }
    });
    upstream.pipe(res);
  } catch (err) {
    next(err);
  }
});

export default router;

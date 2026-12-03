import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { pipeline } from 'stream/promises';
import mongoose from 'mongoose';
import { Router } from 'express';
import type { drive_v3 } from 'googleapis';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/security.js';
import { GoogleAccount } from '../models/GoogleAccount.js';
import { MediaFile } from '../models/MediaFile.js';
import { getDriveClientForAccount, withRetry } from '../services/driveClient.js';
import { runWithMediaSlot, sharp } from '../services/mediaConcurrency.js';
import { canUserAccessMedia } from '../services/spaceAccess.js';

const router = Router();
const inflightCacheWrites = new Map<string, Promise<boolean>>();

async function atomicConvertToWebp(
  source: string | Buffer,
  targetPath: string,
  maxSize: number,
  quality: number,
): Promise<void> {
  await fsp.mkdir(path.dirname(targetPath), { recursive: true });
  const tempPath = `${targetPath}.${process.pid}.${Date.now()}.tmp.webp`;
  try {
    await sharp(source, { failOn: 'none', limitInputPixels: 100_000_000 })
      .rotate()
      .resize(maxSize, maxSize, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality })
      .toFile(tempPath);
    await fsp.rename(tempPath, targetPath);
  } catch (err) {
    await fsp.rm(tempPath, { force: true }).catch(() => undefined);
    throw err;
  }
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

router.use(requireAuth);

router.get('/:id/thumbnail', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError(404, 'MEDIA_NOT_FOUND', 'Media not found');
    }
    const media = await MediaFile.findById(req.params.id);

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
        await fsp.access(candidate);
        res.setHeader('Content-Type', 'image/webp');
        res.setHeader('Cache-Control', 'private, max-age=604800, immutable');
        res.sendFile(candidate);
        return;
      } catch {
        // Check next candidate
      }
    }

    const account = await GoogleAccount.findOne({
      _id: media.googleAccountId,
      userId: media.userId,
    });
    if (!account) {
      throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Associated Google account not found');
    }

    const { drive, oauth2Client } = await getDriveClientForAccount(account);

    const fetchSmallDriveThumb = async (url: string): Promise<Response> => {
      const tokenRes = await oauth2Client.getAccessToken();
      return fetch(url, {
        headers: tokenRes.token ? { Authorization: `Bearer ${tokenRes.token}` } : {},
      });
    };

    let driveThumbRes: Response | null = media.driveThumbnailLink
      ? await fetchSmallDriveThumb(media.driveThumbnailLink).catch(() => null)
      : null;

    // Refresh expired Drive thumbnailLink via lightweight metadata call before downloading full image
    if (!driveThumbRes || !driveThumbRes.ok) {
      const metaRes = await withRetry(() =>
        drive.files.get({
          fileId: media.driveFileId,
          fields: 'thumbnailLink',
          supportsAllDrives: true,
        }),
      ).catch(() => null);
      const freshLink = metaRes?.data?.thumbnailLink || undefined;
      if (freshLink && freshLink !== media.driveThumbnailLink) {
        await MediaFile.updateOne(
          { _id: media._id },
          { $set: { driveThumbnailLink: freshLink } },
        ).catch(() => undefined);
        driveThumbRes = await fetchSmallDriveThumb(freshLink).catch(() => null);
      }
    }

    if (driveThumbRes && driveThumbRes.ok) {
      const buf = Buffer.from(await driveThumbRes.arrayBuffer());
      const wrote = await runDeduplicatedCacheTask(`thumb:${String(media._id)}`, async () => {
        try {
          await runWithMediaSlot(() => atomicConvertToWebp(buf, expectedThumbPath, 480, 80));
          return true;
        } catch {
          return false;
        }
      });
      if (wrote) {
        res.setHeader('Content-Type', 'image/webp');
        res.setHeader('Cache-Control', 'private, max-age=86400');
        res.sendFile(expectedThumbPath);
        return;
      }
      res.setHeader('Content-Type', driveThumbRes.headers.get('content-type') || 'image/jpeg');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.send(buf);
      return;
    }

    // Last resort for images: stream from Drive to temp file under bounded concurrency
    if (media.mediaType === 'image') {
      const wrote = await runDeduplicatedCacheTask(`thumb-raw:${String(media._id)}`, async () => {
        if (res.destroyed || req.destroyed) return false;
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
          } catch {
            return false;
          } finally {
            await fsp.rm(tempSrc, { force: true }).catch(() => undefined);
          }
        });
      });

      if (wrote) {
        res.setHeader('Content-Type', 'image/webp');
        res.setHeader('Cache-Control', 'private, max-age=86400');
        res.sendFile(expectedThumbPath);
        return;
      }
    }

    res.status(404).json({ error: { code: 'THUMBNAIL_UNAVAILABLE', message: 'Thumbnail unavailable' } });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/content', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError(404, 'MEDIA_NOT_FOUND', 'Media not found');
    }
    const media = await MediaFile.findById(req.params.id);
    if (!media || !(await canUserAccessMedia(req.user!.id, media))) {
      throw new AppError(404, 'MEDIA_NOT_FOUND', 'Media not found');
    }

    const isViewMode = req.query.mode === 'view' && req.query.download !== '1';
    const previewPath = path.resolve(
      env.THUMBNAIL_CACHE_DIR,
      String(media.userId),
      'previews',
      `${String(media._id)}.webp`,
    );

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

    const account = await GoogleAccount.findOne({
      _id: media.googleAccountId,
      userId: media.userId,
    });
    if (!account) {
      throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Associated Google account not found');
    }

    const { drive } = await getDriveClientForAccount(account);
    const rangeHeader = req.get('range');
    const isDownload = req.query.download === '1';

    if (isViewMode && media.mediaType === 'image') {
      const wrote = await runDeduplicatedCacheTask(`view:${String(media._id)}`, async () => {
        if (res.destroyed || req.destroyed) return false;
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
      // If sharp conversion failed (e.g. RAW format), fall through to streaming proxy below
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

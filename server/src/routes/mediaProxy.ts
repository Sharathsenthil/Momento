import fsp from 'fs/promises';
import path from 'path';
import mongoose from 'mongoose';
import { Router } from 'express';
import sharp from 'sharp';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/security.js';
import { GoogleAccount } from '../models/GoogleAccount.js';
import { MediaFile } from '../models/MediaFile.js';
import { getDriveClientForAccount, withRetry } from '../services/driveClient.js';
import { canUserAccessMedia } from '../services/spaceAccess.js';

const router = Router();
const inflightCacheWrites = new Map<string, Promise<Buffer>>();

async function atomicWriteBuffer(targetPath: string, data: Buffer): Promise<void> {
  await fsp.mkdir(path.dirname(targetPath), { recursive: true });
  const tempPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tempPath, data);
  await fsp.rename(tempPath, targetPath);
}

async function runDeduplicatedCacheTask(
  cacheKey: string,
  task: () => Promise<Buffer>,
): Promise<Buffer> {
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

    if (media.driveThumbnailLink) {
      const tokenRes = await oauth2Client.getAccessToken();
      const driveThumbRes = await fetch(media.driveThumbnailLink, {
        headers: tokenRes.token ? { Authorization: `Bearer ${tokenRes.token}` } : {},
      });
      if (driveThumbRes.ok) {
        const buf = Buffer.from(await driveThumbRes.arrayBuffer());
        // Persist resized WebP thumbnail atomically with inflight dedupe
        try {
          const webpBuf = await runDeduplicatedCacheTask(`thumb:${String(media._id)}`, async () => {
            const converted = await sharp(buf, { failOn: 'none' })
              .rotate()
              .resize(480, 480, { fit: 'inside', withoutEnlargement: true })
              .webp({ quality: 80 })
              .toBuffer();
            await atomicWriteBuffer(expectedThumbPath, converted);
            return converted;
          });
          res.setHeader('Content-Type', 'image/webp');
          res.setHeader('Cache-Control', 'private, max-age=86400');
          res.send(webpBuf);
          return;
        } catch {
          res.setHeader('Content-Type', driveThumbRes.headers.get('content-type') || 'image/jpeg');
          res.setHeader('Cache-Control', 'private, max-age=3600');
          res.send(buf);
          return;
        }
      }
    }

    // Last resort for images: stream from Drive and populate thumbnail cache
    if (media.mediaType === 'image') {
      const driveRes = await withRetry(() =>
        drive.files.get(
          { fileId: media.driveFileId, alt: 'media', supportsAllDrives: true },
          { responseType: 'arraybuffer' },
        ),
      );
      const rawBuf = Buffer.from(driveRes.data as ArrayBuffer);
      try {
        const webpBuf = await runDeduplicatedCacheTask(`thumb-raw:${String(media._id)}`, async () => {
          const converted = await sharp(rawBuf, { failOn: 'none' })
            .rotate()
            .resize(480, 480, { fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 80 })
            .toBuffer();
          await atomicWriteBuffer(expectedThumbPath, converted);
          return converted;
        });
        res.setHeader('Content-Type', 'image/webp');
        res.setHeader('Cache-Control', 'private, max-age=86400');
        res.send(webpBuf);
        return;
      } catch {
        res.setHeader('Content-Type', media.mimeType || 'image/jpeg');
        res.setHeader('Cache-Control', 'private, max-age=3600');
        res.send(rawBuf);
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
      try {
        const viewBuf = await runDeduplicatedCacheTask(`view:${String(media._id)}`, async () => {
          const driveRes = await withRetry(() =>
            drive.files.get(
              { fileId: media.driveFileId, alt: 'media', supportsAllDrives: true },
              { responseType: 'arraybuffer' },
            ),
          );
          const rawBuf = Buffer.from(driveRes.data as ArrayBuffer);
          try {
            const converted = await sharp(rawBuf, { failOn: 'none' })
              .rotate()
              .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
              .webp({ quality: 85 })
              .toBuffer();
            await atomicWriteBuffer(previewPath, converted);
            return converted;
          } catch {
            return rawBuf;
          }
        });
        const isWebp = viewBuf.subarray(0, 4).toString('ascii') === 'RIFF';
        res.setHeader('Content-Type', isWebp ? 'image/webp' : media.mimeType || 'image/jpeg');
        res.setHeader('Cache-Control', isWebp ? 'private, max-age=604800' : 'private, max-age=3600');
        res.send(viewBuf);
        return;
      } catch (err) {
        next(err);
        return;
      }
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

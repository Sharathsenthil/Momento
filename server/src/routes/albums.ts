import mongoose from 'mongoose';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/security.js';
import { Album, type IAlbum } from '../models/Album.js';
import { AlbumItem } from '../models/AlbumItem.js';
import { Favorite } from '../models/Favorite.js';
import { LinkedFolder } from '../models/LinkedFolder.js';
import { MediaFile } from '../models/MediaFile.js';
import { assertSpaceMembership, canUserAccessMedia } from '../services/spaceAccess.js';

const router = Router();
router.use(requireAuth);

const createAlbumSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional(),
  spaceId: z.string().nullable().optional(),
});

const updateAlbumSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(500).optional(),
  coverMediaId: z.string().optional(),
});

const addItemsSchema = z.object({
  mediaIds: z.array(z.string().min(1)).min(1).max(500),
});

const reorderSchema = z.object({
  mediaIds: z.array(z.string().min(1)).min(1),
});

async function assertAlbumAccess(
  albumId: string,
  userId: string,
  requireWrite: boolean,
): Promise<IAlbum> {
  if (!mongoose.isValidObjectId(albumId)) {
    throw new AppError(404, 'ALBUM_NOT_FOUND', 'Album not found');
  }
  const album = await Album.findById(albumId);
  if (!album) {
    throw new AppError(404, 'ALBUM_NOT_FOUND', 'Album not found');
  }

  if (album.spaceId) {
    await assertSpaceMembership(
      String(album.spaceId),
      userId,
      requireWrite ? ['owner', 'contributor'] : undefined,
    );
    return album;
  }

  if (String(album.userId) !== userId) {
    throw new AppError(404, 'ALBUM_NOT_FOUND', 'Album not found');
  }
  return album;
}

router.get('/', async (req, res, next) => {
  try {
    const userId = new mongoose.Types.ObjectId(req.user!.id);
    const spaceId =
      typeof req.query.spaceId === 'string' && req.query.spaceId ? req.query.spaceId : undefined;

    let albumQuery: Record<string, unknown> = { userId, spaceId: null };
    if (spaceId) {
      const { space } = await assertSpaceMembership(spaceId, req.user!.id);
      albumQuery = { spaceId: space._id };
    }

    const albums = await Album.find(albumQuery).sort({ updatedAt: -1 }).lean();
    const albumIds = albums.map((a) => a._id);

    const itemStats = await AlbumItem.aggregate([
      { $match: { albumId: { $in: albumIds } } },
      { $sort: { order: 1, addedAt: 1 } },
      {
        $lookup: {
          from: MediaFile.collection.name,
          localField: 'mediaId',
          foreignField: '_id',
          as: 'mediaDoc',
        },
      },
      { $unwind: '$mediaDoc' },
      { $match: { 'mediaDoc.isTrashedInDrive': { $ne: true } } },
      {
        $group: {
          _id: '$albumId',
          count: { $sum: 1 },
          firstMediaId: { $first: '$mediaId' },
        },
      },
    ]);

    const statsMap = new Map(
      (
        itemStats as {
          _id: mongoose.Types.ObjectId;
          count: number;
          firstMediaId?: mongoose.Types.ObjectId;
        }[]
      ).map((s) => [String(s._id), s]),
    );

    res.json({
      albums: albums.map((a) => {
        const stats = statsMap.get(String(a._id));
        return {
          id: String(a._id),
          title: a.title,
          description: a.description,
          spaceId: a.spaceId ? String(a.spaceId) : undefined,
          coverMediaId: a.coverMediaId
            ? String(a.coverMediaId)
            : stats?.firstMediaId
              ? String(stats.firstMediaId)
              : undefined,
          itemCount: stats?.count ?? 0,
          isAutoSynced: Boolean(a.isAutoSynced),
          linkedFolderId: a.linkedFolderId ? String(a.linkedFolderId) : undefined,
          createdAt: a.createdAt,
          updatedAt: a.updatedAt,
        };
      }),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const data = createAlbumSchema.parse(req.body);
    let spaceObjectId: mongoose.Types.ObjectId | undefined;
    if (data.spaceId) {
      const { space } = await assertSpaceMembership(data.spaceId, req.user!.id, [
        'owner',
        'contributor',
      ]);
      spaceObjectId = space._id;
    }

    const album = await Album.create({
      userId: req.user!.id,
      ...(spaceObjectId ? { spaceId: spaceObjectId } : {}),
      title: data.title,
      description: data.description,
    });
    res.status(201).json({
      album: {
        id: String(album._id),
        title: album.title,
        description: album.description,
        spaceId: album.spaceId ? String(album.spaceId) : undefined,
        itemCount: 0,
        createdAt: album.createdAt,
        updatedAt: album.updatedAt,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const userId = new mongoose.Types.ObjectId(req.user!.id);
    const album = await assertAlbumAccess(req.params.id, req.user!.id, false);

    const albumItems = await AlbumItem.find({ albumId: album._id })
      .sort({ order: 1, addedAt: 1 })
      .lean();
    const mediaIds = albumItems.map((i) => i.mediaId);

    const [mediaDocs, favorites, folders] = await Promise.all([
      MediaFile.find({ _id: { $in: mediaIds }, isTrashedInDrive: { $ne: true } }).lean(),
      Favorite.find({ userId, mediaId: { $in: mediaIds } }).select('mediaId').lean(),
      LinkedFolder.find(album.spaceId ? { spaceId: album.spaceId } : { userId })
        .select('_id displayLabel')
        .lean(),
    ]);

    const mediaMap = new Map(mediaDocs.map((m) => [String(m._id), m]));
    const favSet = new Set(favorites.map((f) => String(f.mediaId)));
    const folderMap = new Map(folders.map((f) => [String(f._id), f.displayLabel]));

    const items = albumItems
      .map((ai) => mediaMap.get(String(ai.mediaId)))
      .filter((m): m is NonNullable<typeof m> => Boolean(m))
      .map((doc) => ({
        id: String(doc._id),
        googleAccountId: String(doc.googleAccountId),
        driveFileId: doc.driveFileId,
        fileName: doc.fileName,
        mimeType: doc.mimeType,
        mediaType: doc.mediaType,
        fileSize: doc.fileSize,
        captureDate: doc.captureDate,
        captureTimeZoneOffset: doc.captureTimeZoneOffset,
        captureDateSource: doc.captureDateSource,
        isDateEstimated: doc.isDateEstimated,
        width: doc.width,
        height: doc.height,
        durationSeconds: doc.durationSeconds,
        camera: doc.camera,
        gps: doc.gps,
        folderIds: doc.folderIds.map(String),
        folderLabels: doc.folderIds.map((fid) => folderMap.get(String(fid)) || 'Linked Folder'),
        isFavorite: favSet.has(String(doc._id)),
        webViewLink: doc.driveWebViewLink,
        indexedAt: doc.indexedAt,
      }));

    res.json({
      album: {
        id: String(album._id),
        title: album.title,
        description: album.description,
        spaceId: album.spaceId ? String(album.spaceId) : undefined,
        coverMediaId: album.coverMediaId ? String(album.coverMediaId) : items[0]?.id,
        itemCount: items.length,
        isAutoSynced: Boolean(album.isAutoSynced),
        linkedFolderId: album.linkedFolderId ? String(album.linkedFolderId) : undefined,
        createdAt: album.createdAt,
        updatedAt: album.updatedAt,
      },
      items,
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const data = updateAlbumSchema.parse(req.body);
    const album = await assertAlbumAccess(req.params.id, req.user!.id, true);

    if (data.title !== undefined) album.title = data.title;
    if (data.description !== undefined) album.description = data.description;
    if (data.coverMediaId && mongoose.isValidObjectId(data.coverMediaId)) {
      album.coverMediaId = new mongoose.Types.ObjectId(data.coverMediaId);
    }
    await album.save();

    res.json({
      album: {
        id: String(album._id),
        title: album.title,
        description: album.description,
        spaceId: album.spaceId ? String(album.spaceId) : undefined,
        coverMediaId: album.coverMediaId ? String(album.coverMediaId) : undefined,
        createdAt: album.createdAt,
        updatedAt: album.updatedAt,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const album = await assertAlbumAccess(req.params.id, req.user!.id, true);
    await AlbumItem.deleteMany({ albumId: album._id });
    await Album.deleteOne({ _id: album._id });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/items', async (req, res, next) => {
  try {
    const data = addItemsSchema.parse(req.body);
    const userId = new mongoose.Types.ObjectId(req.user!.id);
    const album = await assertAlbumAccess(req.params.id, req.user!.id, true);

    const validIds = data.mediaIds
      .filter((id) => mongoose.isValidObjectId(id))
      .map((id) => new mongoose.Types.ObjectId(id));

    const candidates = await MediaFile.find({ _id: { $in: validIds } })
      .select('_id userId folderIds')
      .lean();

    const accessibleMedia = [];
    for (const m of candidates) {
      if (await canUserAccessMedia(req.user!.id, m)) {
        accessibleMedia.push(m);
      }
    }

    const currentMax = await AlbumItem.findOne({ albumId: album._id })
      .sort({ order: -1 })
      .select('order')
      .lean();
    let nextOrder = (currentMax?.order ?? -1) + 1;

    if (accessibleMedia.length > 0) {
      await AlbumItem.bulkWrite(
        accessibleMedia.map((m) => ({
          updateOne: {
            filter: { albumId: album._id, mediaId: m._id },
            update: {
              $setOnInsert: {
                userId,
                albumId: album._id,
                mediaId: m._id,
                order: nextOrder++,
                addedAt: new Date(),
              },
            },
            upsert: true,
          },
        })),
      );
    }

    await Album.updateOne({ _id: album._id }, { $set: { updatedAt: new Date() } });
    res.json({ addedCount: accessibleMedia.length });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/items/:mediaId', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.mediaId)) {
      throw new AppError(404, 'MEDIA_NOT_FOUND', 'Media item not found in album');
    }
    const album = await assertAlbumAccess(req.params.id, req.user!.id, true);
    const mediaObjId = new mongoose.Types.ObjectId(req.params.mediaId);
    await AlbumItem.deleteOne({
      albumId: album._id,
      mediaId: mediaObjId,
    });
    if (album.coverMediaId && String(album.coverMediaId) === req.params.mediaId) {
      await Album.updateOne({ _id: album._id }, { $unset: { coverMediaId: 1 } });
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/reorder', async (req, res, next) => {
  try {
    const data = reorderSchema.parse(req.body);
    const album = await assertAlbumAccess(req.params.id, req.user!.id, true);

    const ops = data.mediaIds
      .filter((id) => mongoose.isValidObjectId(id))
      .map((mediaId, index) => ({
        updateOne: {
          filter: { albumId: album._id, mediaId: new mongoose.Types.ObjectId(mediaId) },
          update: { $set: { order: index } },
        },
      }));

    if (ops.length > 0) {
      await AlbumItem.bulkWrite(ops);
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;

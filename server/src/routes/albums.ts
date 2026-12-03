import mongoose from 'mongoose';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/security.js';
import { Album } from '../models/Album.js';
import { AlbumItem } from '../models/AlbumItem.js';
import { Favorite } from '../models/Favorite.js';
import { LinkedFolder } from '../models/LinkedFolder.js';
import { MediaFile } from '../models/MediaFile.js';

const router = Router();
router.use(requireAuth);

const createAlbumSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional(),
});

const updateAlbumSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(500).optional(),
  coverMediaId: z.string().optional(),
});

const addItemsSchema = z.object({
  mediaIds: z.array(z.string().min(1)).min(1).max(200),
});

const reorderSchema = z.object({
  mediaIds: z.array(z.string().min(1)).min(1),
});

router.get('/', async (req, res, next) => {
  try {
    const userId = new mongoose.Types.ObjectId(req.user!.id);
    const albums = await Album.find({ userId }).sort({ updatedAt: -1 }).lean();

    const itemStats = await AlbumItem.aggregate([
      { $match: { userId } },
      { $sort: { order: 1, addedAt: 1 } },
      {
        $group: {
          _id: '$albumId',
          count: { $sum: 1 },
          firstMediaId: { $first: '$mediaId' },
        },
      },
    ]);

    const statsMap = new Map(
      (itemStats as { _id: mongoose.Types.ObjectId; count: number; firstMediaId?: mongoose.Types.ObjectId }[]).map(
        (s) => [String(s._id), s],
      ),
    );

    res.json({
      albums: albums.map((a) => {
        const stats = statsMap.get(String(a._id));
        return {
          id: String(a._id),
          title: a.title,
          description: a.description,
          coverMediaId: a.coverMediaId
            ? String(a.coverMediaId)
            : stats?.firstMediaId
              ? String(stats.firstMediaId)
              : undefined,
          itemCount: stats?.count ?? 0,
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
    const album = await Album.create({
      userId: req.user!.id,
      title: data.title,
      description: data.description,
    });
    res.status(201).json({
      album: {
        id: String(album._id),
        title: album.title,
        description: album.description,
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
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError(404, 'ALBUM_NOT_FOUND', 'Album not found');
    }
    const userId = new mongoose.Types.ObjectId(req.user!.id);
    const album = await Album.findOne({ _id: req.params.id, userId }).lean();
    if (!album) {
      throw new AppError(404, 'ALBUM_NOT_FOUND', 'Album not found');
    }

    const albumItems = await AlbumItem.find({ albumId: album._id, userId })
      .sort({ order: 1, addedAt: 1 })
      .lean();
    const mediaIds = albumItems.map((i) => i.mediaId);

    const [mediaDocs, favorites, folders] = await Promise.all([
      MediaFile.find({ _id: { $in: mediaIds }, userId, isTrashedInDrive: { $ne: true } }).lean(),
      Favorite.find({ userId, mediaId: { $in: mediaIds } }).select('mediaId').lean(),
      LinkedFolder.find({ userId }).select('_id displayLabel').lean(),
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
        coverMediaId: album.coverMediaId ? String(album.coverMediaId) : items[0]?.id,
        itemCount: items.length,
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
    const album = await Album.findOne({ _id: req.params.id, userId: req.user!.id });
    if (!album) {
      throw new AppError(404, 'ALBUM_NOT_FOUND', 'Album not found');
    }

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
    const album = await Album.findOne({ _id: req.params.id, userId: req.user!.id });
    if (!album) {
      throw new AppError(404, 'ALBUM_NOT_FOUND', 'Album not found');
    }
    await AlbumItem.deleteMany({ albumId: album._id, userId: req.user!.id });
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
    const album = await Album.findOne({ _id: req.params.id, userId });
    if (!album) {
      throw new AppError(404, 'ALBUM_NOT_FOUND', 'Album not found');
    }

    const validIds = data.mediaIds
      .filter((id) => mongoose.isValidObjectId(id))
      .map((id) => new mongoose.Types.ObjectId(id));

    const ownedMedia = await MediaFile.find({ _id: { $in: validIds }, userId })
      .select('_id')
      .lean();

    const currentMax = await AlbumItem.findOne({ albumId: album._id })
      .sort({ order: -1 })
      .select('order')
      .lean();
    let nextOrder = (currentMax?.order ?? -1) + 1;

    for (const m of ownedMedia) {
      await AlbumItem.findOneAndUpdate(
        { albumId: album._id, mediaId: m._id },
        {
          $setOnInsert: {
            userId,
            albumId: album._id,
            mediaId: m._id,
            order: nextOrder++,
            addedAt: new Date(),
          },
        },
        { upsert: true },
      );
    }

    await Album.updateOne({ _id: album._id }, { $set: { updatedAt: new Date() } });
    res.json({ addedCount: ownedMedia.length });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/items/:mediaId', async (req, res, next) => {
  try {
    const userId = new mongoose.Types.ObjectId(req.user!.id);
    await AlbumItem.deleteOne({
      albumId: req.params.id,
      mediaId: req.params.mediaId,
      userId,
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/reorder', async (req, res, next) => {
  try {
    const data = reorderSchema.parse(req.body);
    const userId = new mongoose.Types.ObjectId(req.user!.id);
    const album = await Album.findOne({ _id: req.params.id, userId });
    if (!album) {
      throw new AppError(404, 'ALBUM_NOT_FOUND', 'Album not found');
    }

    const ops = data.mediaIds
      .filter((id) => mongoose.isValidObjectId(id))
      .map((mediaId, index) => ({
        updateOne: {
          filter: { albumId: album._id, mediaId: new mongoose.Types.ObjectId(mediaId), userId },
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

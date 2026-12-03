import mongoose from 'mongoose';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/security.js';
import { Favorite } from '../models/Favorite.js';
import { MediaFile } from '../models/MediaFile.js';
import { canUserAccessMedia } from '../services/spaceAccess.js';

const router = Router();
router.use(requireAuth);

const batchFavoritesSchema = z.object({
  mediaIds: z.array(z.string().min(1)).min(1).max(500),
  favorite: z.boolean().default(true),
});

router.get('/', async (req, res, next) => {
  try {
    const favorites = await Favorite.find({ userId: req.user!.id })
      .sort({ createdAt: -1 })
      .select('mediaId createdAt')
      .lean();
    res.json({
      favoriteMediaIds: favorites.map((f) => String(f.mediaId)),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:mediaId/toggle', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.mediaId)) {
      throw new AppError(404, 'MEDIA_NOT_FOUND', 'Media not found');
    }

    const userId = new mongoose.Types.ObjectId(req.user!.id);
    const mediaId = new mongoose.Types.ObjectId(req.params.mediaId);

    const media = await MediaFile.findById(mediaId).select('_id userId folderIds').lean();
    if (!media || !(await canUserAccessMedia(req.user!.id, media))) {
      throw new AppError(404, 'MEDIA_NOT_FOUND', 'Media not found');
    }

    const existing = await Favorite.findOne({ userId, mediaId });
    if (existing) {
      await Favorite.deleteOne({ _id: existing._id });
      res.json({ isFavorite: false });
      return;
    }

    await Favorite.create({ userId, mediaId });
    res.json({ isFavorite: true });
  } catch (err) {
    next(err);
  }
});

router.post('/batch', async (req, res, next) => {
  try {
    const data = batchFavoritesSchema.parse(req.body);
    const userId = new mongoose.Types.ObjectId(req.user!.id);

    const validIds = data.mediaIds
      .filter((id) => mongoose.isValidObjectId(id))
      .map((id) => new mongoose.Types.ObjectId(id));

    const candidates = await MediaFile.find({ _id: { $in: validIds } })
      .select('_id userId folderIds')
      .lean();

    const accessibleIds: mongoose.Types.ObjectId[] = [];
    for (const m of candidates) {
      if (await canUserAccessMedia(req.user!.id, m)) {
        accessibleIds.push(m._id);
      }
    }

    if (accessibleIds.length > 0) {
      if (data.favorite) {
        await Favorite.bulkWrite(
          accessibleIds.map((mediaId) => ({
            updateOne: {
              filter: { userId, mediaId },
              update: { $setOnInsert: { userId, mediaId, createdAt: new Date() } },
              upsert: true,
            },
          })),
        );
      } else {
        await Favorite.deleteMany({ userId, mediaId: { $in: accessibleIds } });
      }
    }

    res.json({ ok: true, count: accessibleIds.length, favorite: data.favorite });
  } catch (err) {
    next(err);
  }
});

export default router;

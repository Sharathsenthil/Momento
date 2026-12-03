import mongoose from 'mongoose';
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/security.js';
import { Favorite } from '../models/Favorite.js';
import { MediaFile } from '../models/MediaFile.js';
import { canUserAccessMedia } from '../services/spaceAccess.js';

const router = Router();
router.use(requireAuth);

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

export default router;

import fs from 'fs/promises';
import path from 'path';
import mongoose from 'mongoose';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { clearAuthCookies, clearAuthUserCache, requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/security.js';
import { AuditLog } from '../models/AuditLog.js';
import { GoogleAccount } from '../models/GoogleAccount.js';
import { User } from '../models/User.js';
import { recordAuditLog } from '../utils/audit.js';

const router = Router();

const updateProfileSchema = z.object({
  displayName: z.string().trim().min(2).max(80).optional(),
  avatarUrl: z
    .string()
    .trim()
    .max(2048)
    .refine(
      (val) =>
        val === '' ||
        val.startsWith('https://') ||
        val.startsWith('http://') ||
        val.startsWith('data:image/'),
      'Avatar must be an http(s) URL or data:image URI',
    )
    .optional(),
  preferences: z
    .object({
      theme: z.enum(['light', 'dark', 'system', 'love']).optional(),
      sortOrder: z.enum(['desc', 'asc']).optional(),
    })
    .optional(),
  syncSettings: z
    .object({
      autoSyncEnabled: z.boolean().optional(),
      syncIntervalMinutes: z.number().int().min(5).max(1440).optional(),
    })
    .optional(),
});

router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const userObjId = new mongoose.Types.ObjectId(req.user!.id);
    const [user, connectedAccountsCount, linkedFoldersCount, indexedMediaCount] = await Promise.all([
      User.findById(userObjId),
      GoogleAccount.countDocuments({ userId: userObjId }),
      mongoose.connection.models.LinkedFolder
        ? mongoose.connection.models.LinkedFolder.countDocuments({ userId: userObjId })
        : Promise.resolve(0),
      mongoose.connection.models.MediaFile
        ? mongoose.connection.models.MediaFile.countDocuments({
            userId: userObjId,
            isTrashedInDrive: false,
          })
        : Promise.resolve(0),
    ]);
    if (!user) {
      throw new AppError(404, 'NOT_FOUND', 'Profile not found');
    }

    res.json({
      user: user.toSafeProfile(),
      stats: {
        connectedAccountsCount,
        linkedFoldersCount,
        indexedMediaCount,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/', async (req, res, next) => {
  try {
    const data = updateProfileSchema.parse(req.body);
    const user = await User.findById(req.user!.id);
    if (!user) {
      throw new AppError(404, 'NOT_FOUND', 'Profile not found');
    }

    if (data.displayName !== undefined) {
      user.displayName = data.displayName;
      clearAuthUserCache(String(user._id));
    }
    if (data.avatarUrl !== undefined) {
      user.avatarUrl = data.avatarUrl || undefined;
    }
    if (data.preferences) {
      if (data.preferences.theme) user.preferences.theme = data.preferences.theme;
      if (data.preferences.sortOrder) user.preferences.sortOrder = data.preferences.sortOrder;
    }
    if (data.syncSettings) {
      if (data.syncSettings.autoSyncEnabled !== undefined) {
        user.syncSettings.autoSyncEnabled = data.syncSettings.autoSyncEnabled;
      }
      if (data.syncSettings.syncIntervalMinutes !== undefined) {
        user.syncSettings.syncIntervalMinutes = data.syncSettings.syncIntervalMinutes;
      }
    }

    await user.save();
    await recordAuditLog({ userId: String(user._id), action: 'PROFILE_UPDATED', req });

    res.json({ user: user.toSafeProfile() });
  } catch (err) {
    next(err);
  }
});

router.get('/audit-logs', async (req, res, next) => {
  try {
    const logs = await AuditLog.find({ userId: req.user!.id })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    res.json({ logs });
  } catch (err) {
    next(err);
  }
});

router.delete('/', async (req, res, next) => {
  try {
    const userId = new mongoose.Types.ObjectId(req.user!.id);

    // Delete all application metadata owned by this user; never delete Drive originals.
    const modelNames = [
      'AlbumItem',
      'Album',
      'Favorite',
      'MediaFile',
      'LinkedFolder',
      'SyncJob',
      'GoogleAccount',
      'AuditLog',
    ];

    for (const modelName of modelNames) {
      const model = mongoose.connection.models[modelName];
      if (model) {
        await model.deleteMany({ userId });
      }
    }

    if (mongoose.connection.models.Space) {
      const SpaceModel = mongoose.connection.models.Space;
      const ownedSpaces = await SpaceModel.find({ ownerId: userId }).select('_id').lean();
      const ownedSpaceIds = ownedSpaces.map((s) => s._id);
      if (ownedSpaceIds.length > 0 && mongoose.connection.models.LinkedFolder) {
        await mongoose.connection.models.LinkedFolder.updateMany(
          { spaceId: { $in: ownedSpaceIds } },
          { $unset: { spaceId: 1 } },
        );
      }
      if (mongoose.connection.models.SpaceInvite) {
        await mongoose.connection.models.SpaceInvite.deleteMany({
          $or: [{ invitedByUserId: userId }, { spaceId: { $in: ownedSpaceIds } }],
        });
      }
      await SpaceModel.deleteMany({ ownerId: userId });
      await SpaceModel.updateMany(
        { 'members.userId': userId },
        { $pull: { members: { userId } } },
      );
    }

    await User.deleteOne({ _id: userId });
    clearAuthUserCache(String(userId));

    // Remove user's local cached thumbnails
    const userThumbDir = path.resolve(env.THUMBNAIL_CACHE_DIR, String(userId));
    await fs.rm(userThumbDir, { recursive: true, force: true });

    clearAuthCookies(res);
    res.json({ ok: true, message: 'Account and application metadata deleted.' });
  } catch (err) {
    next(err);
  }
});

export default router;

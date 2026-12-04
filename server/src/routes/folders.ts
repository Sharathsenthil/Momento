import fs from 'fs/promises';
import path from 'path';
import mongoose from 'mongoose';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/security.js';
import { Album } from '../models/Album.js';
import { AlbumItem } from '../models/AlbumItem.js';
import { Favorite } from '../models/Favorite.js';
import { GoogleAccount } from '../models/GoogleAccount.js';
import { LinkedFolder } from '../models/LinkedFolder.js';
import { Space } from '../models/Space.js';
import { User } from '../models/User.js';
import { listDriveFolders } from '../services/driveClient.js';
import {
  deleteAutoSyncedAlbumsForFolders,
  syncAutoAlbumsSpace,
} from '../services/autoAlbums.js';
import { assertSpaceMembership } from '../services/spaceAccess.js';
import { recordAuditLog } from '../utils/audit.js';
import { cancelSyncForFolder, enqueueUserSync } from '../workers/syncWorker.js';

const router = Router();

const linkFoldersSchema = z.object({
  googleAccountId: z.string().min(1),
  spaceId: z.string().nullable().optional(),
  folders: z
    .array(
      z.object({
        driveFolderId: z.string().min(1),
        driveFolderName: z.string().min(1).max(255),
        displayLabel: z.string().trim().min(1).max(120).optional(),
        parentDriveFolderId: z.string().optional(),
      }),
    )
    .min(1)
    .max(50),
});

const updateFolderSchema = z.object({
  displayLabel: z.string().trim().min(1).max(120).optional(),
  syncEnabled: z.boolean().optional(),
  spaceId: z.string().nullable().optional(),
});

router.use(requireAuth);

// Browse Google Drive folders for a connected Google account owned by current user
router.get('/browse/:accountId', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.accountId)) {
      throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Connected Google account not found');
    }
    const account = await GoogleAccount.findOne({
      _id: req.params.accountId,
      userId: req.user!.id,
    });
    if (!account) {
      throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Connected Google account not found');
    }

    const parentId = typeof req.query.parentId === 'string' ? req.query.parentId : 'root';
    const pageToken = typeof req.query.pageToken === 'string' ? req.query.pageToken : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;

    const result = await listDriveFolders({ account, parentId, pageToken, search });

    const linkedIds = new Set(
      (
        await LinkedFolder.find({
          userId: req.user!.id,
          googleAccountId: account._id,
        })
          .select('driveFolderId')
          .lean()
      ).map((f) => f.driveFolderId),
    );

    res.json({
      currentFolder: result.currentFolder,
      nextPageToken: result.nextPageToken,
      folders: result.folders.map((f) => ({
        ...f,
        isLinked: linkedIds.has(f.id),
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const spaceIdParam = typeof req.query.spaceId === 'string' ? req.query.spaceId : undefined;
    const folders = await LinkedFolder.find({ userId: req.user!.id }).sort({ linkedAt: -1 });
    const accounts = await GoogleAccount.find({ userId: req.user!.id })
      .select('_id email')
      .lean();
    const emailById = new Map(accounts.map((a) => [String(a._id), a.email]));

    const spaceIds = Array.from(
      new Set(folders.map((f) => f.spaceId).filter((id): id is mongoose.Types.ObjectId => Boolean(id))),
    );
    const spaces = await Space.find({ _id: { $in: spaceIds } }).select('_id name').lean();
    const spaceNameById = new Map(spaces.map((s) => [String(s._id), s.name]));

    let sharedFolders: {
      id: string;
      displayLabel: string;
      driveFolderName: string;
      imageCount: number;
      videoCount: number;
      syncStatus: string;
      syncEnabled: boolean;
      lastSyncedAt?: Date;
      ownerName: string;
      ownerEmail: string;
      googleAccountEmail: string;
      isMine: boolean;
      spaceId: string;
      spaceName: string;
    }[] = [];

    let targetSpaces: { _id: mongoose.Types.ObjectId; name: string }[] = [];
    if (spaceIdParam) {
      const { space } = await assertSpaceMembership(spaceIdParam, req.user!.id);
      targetSpaces = [{ _id: space._id, name: space.name }];
    } else {
      const memberSpaces = await Space.find({
        'members.userId': new mongoose.Types.ObjectId(req.user!.id),
      })
        .select('_id name')
        .lean();
      targetSpaces = memberSpaces.map((s) => ({ _id: s._id, name: s.name }));
    }

    if (targetSpaces.length > 0) {
      const targetSpaceMap = new Map(targetSpaces.map((s) => [String(s._id), s.name]));
      const spFolders = await LinkedFolder.find({
        spaceId: { $in: targetSpaces.map((s) => s._id) },
      })
        .sort({ linkedAt: -1 })
        .lean();

      const ownerIds = Array.from(new Set(spFolders.map((f) => String(f.userId))));
      const sharedGaIds = Array.from(new Set(spFolders.map((f) => f.googleAccountId)));

      const [owners, sharedGas] = await Promise.all([
        User.find({ _id: { $in: ownerIds } }).select('_id displayName email').lean(),
        GoogleAccount.find({ _id: { $in: sharedGaIds } }).select('_id email').lean(),
      ]);

      const ownerMap = new Map(owners.map((o) => [String(o._id), o]));
      const sharedGaMap = new Map(sharedGas.map((g) => [String(g._id), g.email]));

      sharedFolders = spFolders.map((f) => {
        const owner = ownerMap.get(String(f.userId));
        return {
          id: String(f._id),
          displayLabel: f.displayLabel,
          driveFolderName: f.driveFolderName,
          imageCount: f.imageCount,
          videoCount: f.videoCount,
          syncStatus: f.syncStatus,
          syncEnabled: f.syncEnabled,
          lastSyncedAt: f.lastSyncedAt,
          ownerName: owner?.displayName || 'Collaborator',
          ownerEmail: owner?.email || '',
          googleAccountEmail: sharedGaMap.get(String(f.googleAccountId)) || '',
          isMine: String(f.userId) === req.user!.id,
          spaceId: String(f.spaceId),
          spaceName: targetSpaceMap.get(String(f.spaceId)) || 'Shared Space',
        };
      });
    }

    res.json({
      folders: folders.map((f) =>
        f.toDTO(
          emailById.get(String(f.googleAccountId)),
          f.spaceId ? spaceNameById.get(String(f.spaceId)) : undefined,
        ),
      ),
      sharedFolders,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const data = linkFoldersSchema.parse(req.body);
    const account = await GoogleAccount.findOne({
      _id: data.googleAccountId,
      userId: req.user!.id,
    });
    if (!account) {
      throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Connected Google account not found');
    }

    let targetSpaceId: mongoose.Types.ObjectId | undefined;
    let targetSpaceName: string | undefined;
    if (data.spaceId) {
      const { space } = await assertSpaceMembership(data.spaceId, req.user!.id, [
        'owner',
        'contributor',
      ]);
      targetSpaceId = space._id;
      targetSpaceName = space.name;
    }

    const createdOrUpdated = [];
    for (const item of data.folders) {
      const folder = await LinkedFolder.findOneAndUpdate(
        {
          userId: req.user!.id,
          googleAccountId: account._id,
          driveFolderId: item.driveFolderId,
        },
        {
          $setOnInsert: {
            userId: req.user!.id,
            googleAccountId: account._id,
            driveFolderId: item.driveFolderId,
            driveFolderName: item.driveFolderName,
            displayLabel: item.displayLabel || item.driveFolderName,
            parentDriveFolderId: item.parentDriveFolderId,
            ...(targetSpaceId ? { spaceId: targetSpaceId } : {}),
            syncEnabled: true,
            syncStatus: 'idle',
            linkedAt: new Date(),
          },
        },
        { upsert: true, new: true },
      );
      createdOrUpdated.push(folder.toDTO(account.email, targetSpaceName));
    }

    await recordAuditLog({
      userId: req.user!.id,
      action: 'FOLDERS_LINKED',
      metadata: { count: createdOrUpdated.length, accountEmail: account.email },
      req,
    });

    if (process.env.NODE_ENV !== 'test') {
      void enqueueUserSync(req.user!.id);
    }

    res.status(201).json({ folders: createdOrUpdated });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError(404, 'FOLDER_NOT_FOUND', 'Linked folder not found');
    }
    const data = updateFolderSchema.parse(req.body);
    const folder = await LinkedFolder.findOne({
      _id: req.params.id,
      userId: req.user!.id,
    });
    if (!folder) {
      throw new AppError(404, 'FOLDER_NOT_FOUND', 'Linked folder not found');
    }

    if (data.displayLabel !== undefined) folder.displayLabel = data.displayLabel;
    if (data.syncEnabled !== undefined) folder.syncEnabled = data.syncEnabled;

    let spaceName: string | undefined;
    if (data.spaceId === null) {
      folder.spaceId = undefined;
    } else if (typeof data.spaceId === 'string' && data.spaceId.trim()) {
      const { space } = await assertSpaceMembership(data.spaceId, req.user!.id, [
        'owner',
        'contributor',
      ]);
      folder.spaceId = space._id;
      spaceName = space.name;
    } else if (folder.spaceId) {
      const sp = await Space.findById(folder.spaceId).select('name').lean();
      spaceName = sp?.name;
    }

    await folder.save();
    if (data.spaceId !== undefined) {
      await syncAutoAlbumsSpace({
        userId: req.user!.id,
        linkedFolderId: folder._id,
        spaceId: folder.spaceId,
      });
    }
    const account = await GoogleAccount.findById(folder.googleAccountId).select('email').lean();

    res.json({ folder: folder.toDTO(account?.email, spaceName) });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError(404, 'FOLDER_NOT_FOUND', 'Linked folder not found');
    }
    const folder = await LinkedFolder.findOne({
      _id: req.params.id,
      userId: req.user!.id,
    });
    if (!folder) {
      throw new AppError(404, 'FOLDER_NOT_FOUND', 'Linked folder not found');
    }

    const folderObjectId = folder._id;
    await cancelSyncForFolder(String(folderObjectId));
    await deleteAutoSyncedAlbumsForFolders(req.user!.id, [folderObjectId]);
    await LinkedFolder.deleteOne({ _id: folderObjectId, userId: req.user!.id });
    if (mongoose.connection.models.SyncJob) {
      await mongoose.connection.models.SyncJob.deleteMany({
        userId: req.user!.id,
        linkedFolderId: folderObjectId,
      });
    }

    // Remove this folder reference from indexed media, and clean up orphaned media + references
    if (mongoose.connection.models.MediaFile) {
      const MediaFile = mongoose.connection.models.MediaFile;
      await MediaFile.updateMany(
        { userId: req.user!.id, folderIds: folderObjectId },
        { $pull: { folderIds: folderObjectId } },
      );
      const orphans = await MediaFile.find({
        userId: req.user!.id,
        folderIds: { $size: 0 },
      })
        .select('_id')
        .lean();

      if (orphans.length > 0) {
        const orphanIds = orphans.map((m) => m._id);
        await Promise.all([
          MediaFile.deleteMany({ _id: { $in: orphanIds } }),
          Favorite.deleteMany({ mediaId: { $in: orphanIds } }),
          AlbumItem.deleteMany({ mediaId: { $in: orphanIds } }),
          Album.updateMany(
            { coverMediaId: { $in: orphanIds } },
            { $unset: { coverMediaId: 1 } },
          ),
        ]);
        await Promise.all(
          orphanIds.flatMap((mid) => [
            fs.rm(path.resolve(env.THUMBNAIL_CACHE_DIR, req.user!.id, `${String(mid)}.webp`), {
              force: true,
            }).catch(() => undefined),
            fs.rm(
              path.resolve(env.THUMBNAIL_CACHE_DIR, req.user!.id, 'previews', `${String(mid)}.webp`),
              { force: true },
            ).catch(() => undefined),
            fs.rm(
              path.resolve(env.THUMBNAIL_CACHE_DIR, req.user!.id, 'videos', `${String(mid)}.mp4`),
              { force: true },
            ).catch(() => undefined),
          ]),
        );
      }
    }

    await recordAuditLog({
      userId: req.user!.id,
      action: 'FOLDER_UNLINKED',
      metadata: { driveFolderId: folder.driveFolderId, displayLabel: folder.displayLabel },
      req,
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;

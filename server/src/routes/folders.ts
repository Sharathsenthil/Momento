import mongoose from 'mongoose';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/security.js';
import { GoogleAccount } from '../models/GoogleAccount.js';
import { LinkedFolder } from '../models/LinkedFolder.js';
import { listDriveFolders } from '../services/driveClient.js';
import { recordAuditLog } from '../utils/audit.js';
import { enqueueUserSync } from '../workers/syncWorker.js';

const router = Router();

const linkFoldersSchema = z.object({
  googleAccountId: z.string().min(1),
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
});

router.use(requireAuth);

// Browse Google Drive folders for a connected Google account owned by current user
router.get('/browse/:accountId', async (req, res, next) => {
  try {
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
    const folders = await LinkedFolder.find({ userId: req.user!.id }).sort({ linkedAt: -1 });
    const accounts = await GoogleAccount.find({ userId: req.user!.id })
      .select('_id email')
      .lean();
    const emailById = new Map(accounts.map((a) => [String(a._id), a.email]));

    res.json({
      folders: folders.map((f) => f.toDTO(emailById.get(String(f.googleAccountId)))),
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
            syncEnabled: true,
            syncStatus: 'idle',
            linkedAt: new Date(),
          },
        },
        { upsert: true, new: true },
      );
      createdOrUpdated.push(folder.toDTO(account.email));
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
    await folder.save();

    res.json({ folder: folder.toDTO() });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const folder = await LinkedFolder.findOne({
      _id: req.params.id,
      userId: req.user!.id,
    });
    if (!folder) {
      throw new AppError(404, 'FOLDER_NOT_FOUND', 'Linked folder not found');
    }

    const folderObjectId = folder._id;
    await LinkedFolder.deleteOne({ _id: folderObjectId, userId: req.user!.id });

    // Remove this folder reference from indexed media, and clean up media with zero remaining linked folders
    if (mongoose.connection.models.MediaFile) {
      const MediaFile = mongoose.connection.models.MediaFile;
      await MediaFile.updateMany(
        { userId: req.user!.id, folderIds: folderObjectId },
        { $pull: { folderIds: folderObjectId } },
      );
      await MediaFile.deleteMany({
        userId: req.user!.id,
        folderIds: { $size: 0 },
      });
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

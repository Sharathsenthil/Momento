import mongoose from 'mongoose';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { LinkedFolder } from '../models/LinkedFolder.js';
import { SyncJob } from '../models/SyncJob.js';
import { enqueueUserSync } from '../workers/syncWorker.js';

const router = Router();
router.use(requireAuth);

const triggerSchema = z.object({
  folderId: z.string().optional(),
  fullRescan: z.boolean().optional(),
});

router.post('/trigger', async (req, res, next) => {
  try {
    const data = triggerSchema.parse(req.body || {});
    const jobs = await enqueueUserSync(req.user!.id, {
      folderId: data.folderId,
      fullRescan: data.fullRescan,
    });

    let alreadySyncing = false;
    if (jobs.length === 0) {
      if (data.folderId && mongoose.isValidObjectId(data.folderId)) {
        const folder = await LinkedFolder.findOne({
          _id: data.folderId,
          userId: req.user!.id,
        })
          .select('_id googleAccountId lastSyncedAt')
          .lean();
        if (folder) {
          const activeMatch = await SyncJob.exists({
            userId: req.user!.id,
            status: { $in: ['queued', 'running'] },
            $or: [
              { linkedFolderId: folder._id },
              ...(folder.lastSyncedAt
                ? [{ googleAccountId: folder.googleAccountId, linkedFolderId: null }]
                : []),
            ],
          });
          alreadySyncing = Boolean(activeMatch);
        }
      } else if (!data.folderId) {
        alreadySyncing = Boolean(
          await SyncJob.exists({
            userId: req.user!.id,
            status: { $in: ['queued', 'running'] },
          }),
        );
      }
    }

    res.status(202).json({
      started: jobs.length > 0,
      alreadySyncing,
      jobsCount: jobs.length,
      jobs: jobs.map((j) => ({
        id: String(j._id),
        type: j.type,
        status: j.status,
        googleAccountId: String(j.googleAccountId),
        linkedFolderId: j.linkedFolderId ? String(j.linkedFolderId) : undefined,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/status', async (req, res, next) => {
  try {
    const [activeJobs, recentJobs, folders] = await Promise.all([
      SyncJob.find({
        userId: req.user!.id,
        status: { $in: ['queued', 'running'] },
      })
        .sort({ createdAt: -1 })
        .lean(),
      SyncJob.find({ userId: req.user!.id })
        .sort({ createdAt: -1 })
        .limit(15)
        .lean(),
      LinkedFolder.find({ userId: req.user!.id })
        .select('displayLabel syncStatus lastSyncedAt imageCount videoCount lastError')
        .lean(),
    ]);

    res.json({
      isSyncing: activeJobs.length > 0,
      activeJobs: activeJobs.map((j) => ({
        id: String(j._id),
        type: j.type,
        status: j.status,
        googleAccountId: String(j.googleAccountId),
        linkedFolderId: j.linkedFolderId ? String(j.linkedFolderId) : undefined,
        totalDiscovered: j.totalDiscovered,
        processedCount: j.processedCount,
        failedCount: j.failedCount,
        startedAt: j.startedAt,
      })),
      recentJobs: recentJobs.map((j) => ({
        id: String(j._id),
        type: j.type,
        status: j.status,
        linkedFolderId: j.linkedFolderId ? String(j.linkedFolderId) : undefined,
        totalDiscovered: j.totalDiscovered,
        processedCount: j.processedCount,
        failedCount: j.failedCount,
        startedAt: j.startedAt,
        completedAt: j.completedAt,
        createdAt: j.createdAt,
      })),
      folders: folders.map((f) => ({
        id: String(f._id),
        displayLabel: f.displayLabel,
        syncStatus: f.syncStatus,
        lastSyncedAt: f.lastSyncedAt,
        imageCount: f.imageCount,
        videoCount: f.videoCount,
        lastError: f.lastError,
      })),
    });
  } catch (err) {
    next(err);
  }
});

export default router;

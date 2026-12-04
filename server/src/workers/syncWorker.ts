import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { pipeline } from 'stream/promises';
import mongoose from 'mongoose';
import type { drive_v3 } from '@googleapis/drive';
import { env } from '../config/env.js';
import { GoogleAccount, type IGoogleAccount } from '../models/GoogleAccount.js';
import { LinkedFolder, type ILinkedFolder } from '../models/LinkedFolder.js';
import { MediaFile } from '../models/MediaFile.js';
import { SyncJob, type ISyncJob } from '../models/SyncJob.js';
import { User } from '../models/User.js';
import { getDriveClientForAccount, withRetry } from '../services/driveClient.js';
import {
  addMediaToAutoSyncedAlbum,
  deleteAutoSyncedAlbumBySource,
  ensureAutoSyncedAlbum,
  reconcileFolderAutoAlbums,
  renameAutoSyncedAlbum,
  syncMediaItemAutoAlbumMembership,
} from '../services/autoAlbums.js';
import { enqueueBackgroundGeocoding, stopBackgroundGeocoding } from '../services/geocoder.js';
import { classifyDriveMedia } from '../services/mediaTypes.js';
import {
  extractImageMetadataAndThumb,
  extractVideoMetadataAndThumb,
} from '../services/metadataExtractor.js';

const activeUserSyncs = new Set<string>();
const enqueueLocks = new Map<string, Promise<ISyncJob[]>>();
const runningJobControllers = new Map<
  string,
  {
    userId: string;
    googleAccountId: string;
    linkedFolderId?: string;
    controller: AbortController;
    donePromise: Promise<void>;
  }
>();
let schedulerTimer: NodeJS.Timeout | null = null;
let recoveryTimer: NodeJS.Timeout | null = null;
const MAX_SYNC_RECOVERY_ATTEMPTS = 2;
const MAX_SYNC_DOWNLOAD_BYTES = 250 * 1024 * 1024;

export class SyncCancelledError extends Error {
  constructor(message = 'Sync cancelled') {
    super(message);
    this.name = 'SyncCancelledError';
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new SyncCancelledError('Sync cancelled because folder or account was removed');
  }
}

async function downloadDriveFileToTemp(
  drive: drive_v3.Drive,
  fileId: string,
  destPath: string,
  signal?: AbortSignal,
): Promise<void> {
  throwIfAborted(signal);
  await fsp.mkdir(path.dirname(destPath), { recursive: true });
  const response = await withRetry(() =>
    drive.files.get(
      { fileId, alt: 'media', supportsAllDrives: true },
      { responseType: 'stream' },
    ),
  );
  throwIfAborted(signal);
  try {
    if (signal) {
      await pipeline(response.data as NodeJS.ReadableStream, fs.createWriteStream(destPath), {
        signal,
      });
    } else {
      await pipeline(response.data as NodeJS.ReadableStream, fs.createWriteStream(destPath));
    }
  } catch (err) {
    if (signal?.aborted) {
      throw new SyncCancelledError('Sync download cancelled');
    }
    throw err;
  }
}

async function processDriveFile(params: {
  drive: drive_v3.Drive;
  userId: mongoose.Types.ObjectId;
  googleAccountId: mongoose.Types.ObjectId;
  folderId: mongoose.Types.ObjectId;
  file: drive_v3.Schema$File;
  signal?: AbortSignal;
}): Promise<{
  status: 'processed' | 'skipped' | 'unsupported';
  mediaId?: mongoose.Types.ObjectId;
  hasUnresolvedGps?: boolean;
}> {
  const { drive, userId, googleAccountId, folderId, file, signal } = params;
  throwIfAborted(signal);
  if (!file.id || !file.name) return { status: 'unsupported' };

  const classified = classifyDriveMedia(file.mimeType, file.name);
  if (!classified) return { status: 'unsupported' };

  const driveCreatedTime = file.createdTime ? new Date(file.createdTime) : undefined;
  const driveModifiedTime = file.modifiedTime ? new Date(file.modifiedTime) : undefined;

  const existing = await MediaFile.findOne({
    userId,
    googleAccountId,
    driveFileId: file.id,
  })
    .select('_id driveMd5Checksum driveModifiedTime mimeType driveWebViewLink driveThumbnailLink')
    .lean();

  // Skip re-downloading if file content has not changed
  const isUnchanged =
    existing &&
    ((file.md5Checksum && existing.driveMd5Checksum === file.md5Checksum) ||
      (driveModifiedTime &&
        existing.driveModifiedTime &&
        existing.driveModifiedTime.getTime() === driveModifiedTime.getTime()));

  if (isUnchanged && existing) {
    await MediaFile.updateOne(
      { _id: existing._id },
      {
        $set: {
          fileName: file.name,
          mimeType: file.mimeType || existing.mimeType,
          driveParentIds: file.parents || [],
          driveWebViewLink: file.webViewLink || existing.driveWebViewLink,
          driveThumbnailLink: file.thumbnailLink || existing.driveThumbnailLink,
          isTrashedInDrive: Boolean(file.trashed),
        },
        $addToSet: { folderIds: folderId },
      },
    );
    return { status: 'skipped', mediaId: existing._id };
  }

  const mediaDocId = existing?._id ?? new mongoose.Types.ObjectId();
  const safeExt = classified.extension.replace(/[^a-z0-9]/gi, '') || 'bin';
  const tempFilePath = path.resolve(env.TEMP_MEDIA_DIR, String(userId), `${String(mediaDocId)}.${safeExt}`);
  const thumbPath = path.resolve(env.THUMBNAIL_CACHE_DIR, String(userId), `${String(mediaDocId)}.webp`);
  const fileSizeBytes = Number(file.size || 0);

  try {
    let extracted: Awaited<ReturnType<typeof extractImageMetadataAndThumb>>;
    if (fileSizeBytes > MAX_SYNC_DOWNLOAD_BYTES) {
      // Skip downloading >250MB files onto ephemeral Render disk during background sync; rely on Drive timestamps & CDN/proxy
      const fallbackDate =
        (driveCreatedTime && !Number.isNaN(driveCreatedTime.getTime()) && driveCreatedTime) ||
        (driveModifiedTime && !Number.isNaN(driveModifiedTime.getTime()) && driveModifiedTime) ||
        new Date();
      extracted = {
        captureDate: fallbackDate,
        captureDateSource:
          driveCreatedTime && !Number.isNaN(driveCreatedTime.getTime())
            ? 'Drive_createdTime'
            : 'Drive_modifiedTime',
        isDateEstimated: true,
        thumbnailGenerated: false,
      };
    } else {
      await downloadDriveFileToTemp(drive, file.id, tempFilePath, signal);
      throwIfAborted(signal);

      extracted =
        classified.mediaType === 'image'
          ? await extractImageMetadataAndThumb({
              sourcePath: tempFilePath,
              thumbnailOutputPath: thumbPath,
              driveCreatedTime,
              driveModifiedTime,
              skipGeocoding: true,
            })
          : await extractVideoMetadataAndThumb({
              sourcePath: tempFilePath,
              thumbnailOutputPath: thumbPath,
              driveCreatedTime,
              driveModifiedTime,
            });
    }

    throwIfAborted(signal);

    const saved = await MediaFile.findOneAndUpdate(
      { userId, googleAccountId, driveFileId: file.id },
      {
        $set: {
          fileName: file.name,
          mimeType: file.mimeType || 'application/octet-stream',
          mediaType: classified.mediaType,
          fileExtension: classified.extension,
          fileSize: Number(file.size || 0),
          driveMd5Checksum: file.md5Checksum || undefined,
          driveCreatedTime,
          driveModifiedTime,
          driveWebViewLink: file.webViewLink || undefined,
          driveThumbnailLink: file.thumbnailLink || undefined,
          captureDate: extracted.captureDate,
          captureTimeZoneOffset: extracted.captureTimeZoneOffset,
          captureDateSource: extracted.captureDateSource,
          isDateEstimated: extracted.isDateEstimated,
          width: extracted.width,
          height: extracted.height,
          orientation: extracted.orientation,
          durationSeconds: extracted.durationSeconds,
          camera: extracted.camera,
          gps: extracted.gps,
          driveParentIds: file.parents || [],
          thumbnailPath: extracted.thumbnailGenerated ? thumbPath : undefined,
          isTrashedInDrive: Boolean(file.trashed),
          ...(existing ? {} : { _id: mediaDocId, indexedAt: new Date() }),
        },
        $addToSet: { folderIds: folderId },
      },
      { upsert: true, new: true },
    )
      .select('_id')
      .lean();

    return {
      status: 'processed',
      mediaId: saved?._id ?? mediaDocId,
      hasUnresolvedGps: Boolean(
        extracted.gps &&
          !extracted.gps.city &&
          !extracted.gps.country &&
          !extracted.gps.locationName,
      ),
    };
  } finally {
    await fsp.rm(tempFilePath, { force: true }).catch(() => undefined);
  }
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let index = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index++];
      await worker(current);
    }
  });
  await Promise.all(runners);
}

async function refreshFolderCounts(folderId: mongoose.Types.ObjectId): Promise<void> {
  const [imageCount, videoCount] = await Promise.all([
    MediaFile.countDocuments({
      folderIds: folderId,
      mediaType: 'image',
      isTrashedInDrive: false,
    }),
    MediaFile.countDocuments({
      folderIds: folderId,
      mediaType: 'video',
      isTrashedInDrive: false,
    }),
  ]);
  await LinkedFolder.updateOne({ _id: folderId }, { $set: { imageCount, videoCount } });
}

export async function runInitialFolderSync(
  account: IGoogleAccount,
  folder: ILinkedFolder,
  job: ISyncJob,
  signal?: AbortSignal,
): Promise<void> {
  throwIfAborted(signal);
  const { drive } = await getDriveClientForAccount(account);
  throwIfAborted(signal);

  await LinkedFolder.updateOne(
    { _id: folder._id },
    { $set: { syncStatus: 'syncing', lastError: undefined } },
  );

  // Ensure account has a Changes API startPageToken for future incremental syncs
  if (!account.changesStartPageToken) {
    const startRes = await withRetry(() =>
      drive.changes.getStartPageToken({ supportsAllDrives: true }),
    );
    if (startRes.data.startPageToken) {
      account.changesStartPageToken = startRes.data.startPageToken;
      await account.save();
    }
  }

  type QueueItem = {
    driveFolderId: string;
    firstLevelSubfolder?: { driveFolderId: string; name: string };
  };

  const folderQueue: QueueItem[] = [{ driveFolderId: folder.driveFolderId }];
  const visitedFolders = new Set<string>();
  const firstLevelSubfoldersMap = new Map<string, string>();
  const subfolderRootMap = new Map<string, string>();
  const discoveredByFirstLevel = new Map<
    string,
    { name: string; mediaIds: mongoose.Types.ObjectId[] }
  >();
  const liveAlbumIdByFirstLevel = new Map<string, mongoose.Types.ObjectId>();

  while (folderQueue.length > 0) {
    throwIfAborted(signal);
    const currentItem = folderQueue.shift()!;
    const currentDriveFolderId = currentItem.driveFolderId;
    if (visitedFolders.has(currentDriveFolderId)) continue;
    visitedFolders.add(currentDriveFolderId);

    let pageToken: string | undefined =
      currentDriveFolderId === folder.driveFolderId ? job.checkpointPageToken || undefined : undefined;
    job.checkpointPageToken = undefined;

    do {
      throwIfAborted(signal);
      const listRes = await withRetry(() =>
        drive.files.list({
          q: `'${currentDriveFolderId.replace(/'/g, "\\'")}' in parents and trashed = false`,
          pageSize: env.SYNC_BATCH_SIZE,
          pageToken,
          fields:
            'nextPageToken,files(id,name,mimeType,size,md5Checksum,createdTime,modifiedTime,parents,webViewLink,thumbnailLink,trashed)',
          supportsAllDrives: true,
          includeItemsFromAllDrives: true,
        }),
      );

      const entries = listRes.data.files || [];
      const mediaEntries: drive_v3.Schema$File[] = [];

      for (const entry of entries) {
        if (entry.mimeType === 'application/vnd.google-apps.folder' && entry.id) {
          const isFirstLevel = currentDriveFolderId === folder.driveFolderId;
          const firstLevelSubfolder = isFirstLevel
            ? { driveFolderId: entry.id, name: entry.name || 'Untitled folder' }
            : currentItem.firstLevelSubfolder;

          if (isFirstLevel && firstLevelSubfolder) {
            firstLevelSubfoldersMap.set(entry.id, firstLevelSubfolder.name);
            if (!discoveredByFirstLevel.has(entry.id)) {
              discoveredByFirstLevel.set(entry.id, {
                name: firstLevelSubfolder.name,
                mediaIds: [],
              });
            }
          }
          if (firstLevelSubfolder) {
            subfolderRootMap.set(entry.id, firstLevelSubfolder.driveFolderId);
          }

          folderQueue.push({ driveFolderId: entry.id, firstLevelSubfolder });
        } else if (entry.id && entry.name && classifyDriveMedia(entry.mimeType, entry.name)) {
          mediaEntries.push(entry);
        }
      }

      if (mediaEntries.length > 0) {
        job.totalDiscovered += mediaEntries.length;
        await job.save();

        const batchMediaIds: mongoose.Types.ObjectId[] = [];
        let batchHasUnresolvedGps = false;
        await runWithConcurrency(mediaEntries, env.SYNC_CONCURRENCY, async (file) => {
          throwIfAborted(signal);
          try {
            const result = await processDriveFile({
              drive,
              userId: folder.userId,
              googleAccountId: account._id,
              folderId: folder._id,
              file,
              signal,
            });
            job.processedCount += 1;
            if (result.hasUnresolvedGps) {
              batchHasUnresolvedGps = true;
            }

            if (result.mediaId && currentItem.firstLevelSubfolder) {
              batchMediaIds.push(result.mediaId);
              const bucket = discoveredByFirstLevel.get(
                currentItem.firstLevelSubfolder.driveFolderId,
              );
              if (bucket) {
                bucket.mediaIds.push(result.mediaId);
              }
            }
          } catch (err) {
            if (err instanceof SyncCancelledError || signal?.aborted) {
              throw err;
            }
            job.failedCount += 1;
            if (job.errorLogs.length < 50) {
              job.errorLogs.push({
                fileId: file.id || undefined,
                fileName: file.name || undefined,
                message: (err as Error).message,
                at: new Date(),
              });
            }
          }
        });

        throwIfAborted(signal);

        if (batchHasUnresolvedGps) {
          enqueueBackgroundGeocoding(String(folder.userId));
        }

        // Create/populate the 1st-level subfolder album live as batches complete
        if (currentItem.firstLevelSubfolder && batchMediaIds.length > 0) {
          const fl = currentItem.firstLevelSubfolder;
          let albumId = liveAlbumIdByFirstLevel.get(fl.driveFolderId);
          if (!albumId) {
            const album = await ensureAutoSyncedAlbum({
              userId: folder.userId,
              linkedFolderId: folder._id,
              sourceDriveFolderId: fl.driveFolderId,
              title: fl.name,
              spaceId: folder.spaceId,
            });
            albumId = album._id;
            liveAlbumIdByFirstLevel.set(fl.driveFolderId, albumId);
          }
          await addMediaToAutoSyncedAlbum({
            userId: folder.userId,
            albumId,
            mediaIds: batchMediaIds,
          });
        }
      }

      pageToken = listRes.data.nextPageToken || undefined;
      job.checkpointPageToken = currentDriveFolderId === folder.driveFolderId ? pageToken : undefined;
      await job.save();
    } while (pageToken);
  }

  throwIfAborted(signal);

  const subfolderDriveIds = Array.from(visitedFolders).filter((id) => id !== folder.driveFolderId);
  const firstLevelSubfolders = Array.from(firstLevelSubfoldersMap.entries()).map(
    ([driveFolderId, name]) => ({ driveFolderId, name }),
  );
  const subfolderRoots = Array.from(subfolderRootMap.entries()).map(
    ([driveFolderId, firstLevelDriveFolderId]) => ({ driveFolderId, firstLevelDriveFolderId }),
  );

  await reconcileFolderAutoAlbums({ folder, discoveredByFirstLevel });
  await refreshFolderCounts(folder._id);
  await LinkedFolder.updateOne(
    { _id: folder._id },
    {
      $set: {
        subfolderDriveIds,
        firstLevelSubfolders,
        subfolderRoots,
        syncStatus: 'completed',
        lastSyncedAt: new Date(),
        lastError: undefined,
      },
    },
  );
  enqueueBackgroundGeocoding(String(folder.userId));
}

export async function runIncrementalAccountSync(
  account: IGoogleAccount,
  linkedFolders: ILinkedFolder[],
  job: ISyncJob,
  signal?: AbortSignal,
): Promise<void> {
  throwIfAborted(signal);
  const { drive } = await getDriveClientForAccount(account);
  throwIfAborted(signal);
  if (!account.changesStartPageToken) {
    const startRes = await withRetry(() =>
      drive.changes.getStartPageToken({ supportsAllDrives: true }),
    );
    account.changesStartPageToken = startRes.data.startPageToken || undefined;
    account.lastSyncedAt = new Date();
    await account.save();
    for (const lf of linkedFolders) {
      await refreshFolderCounts(lf._id);
      await LinkedFolder.updateOne(
        { _id: lf._id, syncStatus: { $ne: 'syncing' } },
        { $set: { syncStatus: 'completed', lastSyncedAt: new Date() } },
      );
    }
    return;
  }

  const folderByDriveId = new Map<string, ILinkedFolder>();
  const folderByObjId = new Map<string, ILinkedFolder>();
  const firstLevelNameByFolder = new Map<string, Map<string, string>>();
  const rootBySubfolderByFolder = new Map<string, Map<string, string>>();

  for (const f of linkedFolders) {
    const fKey = String(f._id);
    folderByObjId.set(fKey, f);
    folderByDriveId.set(f.driveFolderId, f);

    const firstLevelMap = new Map<string, string>();
    for (const fl of f.firstLevelSubfolders || []) {
      firstLevelMap.set(fl.driveFolderId, fl.name);
      folderByDriveId.set(fl.driveFolderId, f);
    }
    firstLevelNameByFolder.set(fKey, firstLevelMap);

    const rootMap = new Map<string, string>();
    for (const sr of f.subfolderRoots || []) {
      rootMap.set(sr.driveFolderId, sr.firstLevelDriveFolderId);
      folderByDriveId.set(sr.driveFolderId, f);
    }
    rootBySubfolderByFolder.set(fKey, rootMap);

    for (const subId of f.subfolderDriveIds || []) {
      folderByDriveId.set(subId, f);
    }
  }

  let pageToken: string | undefined = account.changesStartPageToken;
  let newStartPageToken: string | undefined;
  let hasUnresolvedGps = false;

  do {
    throwIfAborted(signal);
    const changesRes = await withRetry(() =>
      drive.changes.list({
        pageToken: pageToken!,
        pageSize: env.SYNC_BATCH_SIZE,
        fields:
          'nextPageToken,newStartPageToken,changes(fileId,removed,file(id,name,mimeType,size,md5Checksum,createdTime,modifiedTime,parents,webViewLink,thumbnailLink,trashed))',
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      }),
    );

    for (const change of changesRes.data.changes || []) {
      throwIfAborted(signal);
      if (!change.fileId) continue;

      if (change.removed || change.file?.trashed) {
        await MediaFile.updateOne(
          { userId: account.userId, googleAccountId: account._id, driveFileId: change.fileId },
          { $set: { isTrashedInDrive: true } },
        );

        const owningFolder = folderByDriveId.get(change.fileId);
        if (owningFolder && change.fileId !== owningFolder.driveFolderId) {
          const fKey = String(owningFolder._id);
          const firstLevelMap = firstLevelNameByFolder.get(fKey);
          const rootMap = rootBySubfolderByFolder.get(fKey);
          if (firstLevelMap?.has(change.fileId)) {
            await deleteAutoSyncedAlbumBySource({
              userId: account.userId,
              linkedFolderId: owningFolder._id,
              sourceDriveFolderId: change.fileId,
            });
            firstLevelMap.delete(change.fileId);
          }
          rootMap?.delete(change.fileId);
          folderByDriveId.delete(change.fileId);
          await LinkedFolder.updateOne(
            { _id: owningFolder._id },
            {
              $pull: {
                subfolderDriveIds: change.fileId,
                firstLevelSubfolders: { driveFolderId: change.fileId },
                subfolderRoots: { driveFolderId: change.fileId },
              },
            },
          );
        }
        continue;
      }

      const file = change.file;
      if (!file || !file.name) continue;

      const matchingParent = (file.parents || []).find((p) => folderByDriveId.has(p));
      const existingMedia = await MediaFile.findOne({
        userId: account.userId,
        googleAccountId: account._id,
        driveFileId: change.fileId,
      })
        .select('_id folderIds driveParentIds')
        .lean();

      const targetFolder = matchingParent
        ? folderByDriveId.get(matchingParent)
        : existingMedia?.folderIds[0]
          ? folderByObjId.get(String(existingMedia.folderIds[0]))
          : undefined;
      const targetFolderId = targetFolder?._id ?? existingMedia?.folderIds[0];

      if (!targetFolderId) continue;

      // Track newly created or renamed subfolders inside linked/shared folders
      if (file.mimeType === 'application/vnd.google-apps.folder' && file.id && targetFolder) {
        const fKey = String(targetFolder._id);
        const firstLevelMap = firstLevelNameByFolder.get(fKey)!;
        const rootMap = rootBySubfolderByFolder.get(fKey)!;
        folderByDriveId.set(file.id, targetFolder);

        if (matchingParent === targetFolder.driveFolderId) {
          firstLevelMap.set(file.id, file.name);
          rootMap.set(file.id, file.id);
          await renameAutoSyncedAlbum({
            userId: account.userId,
            linkedFolderId: targetFolder._id,
            sourceDriveFolderId: file.id,
            title: file.name,
          });
        } else if (matchingParent) {
          const firstLevelId = rootMap.get(matchingParent);
          if (firstLevelId) {
            rootMap.set(file.id, firstLevelId);
          }
        }

        await LinkedFolder.updateOne(
          { _id: targetFolder._id },
          {
            $addToSet: { subfolderDriveIds: file.id },
            $set: {
              firstLevelSubfolders: Array.from(firstLevelMap.entries()).map(
                ([driveFolderId, name]) => ({ driveFolderId, name }),
              ),
              subfolderRoots: Array.from(rootMap.entries()).map(
                ([driveFolderId, firstLevelDriveFolderId]) => ({
                  driveFolderId,
                  firstLevelDriveFolderId,
                }),
              ),
            },
          },
        );
        continue;
      }

      if (!classifyDriveMedia(file.mimeType, file.name)) continue;

      const oldParentIds = existingMedia?.driveParentIds || [];
      job.totalDiscovered += 1;
      try {
        const result = await processDriveFile({
          drive,
          userId: account.userId,
          googleAccountId: account._id,
          folderId: targetFolderId,
          file,
          signal,
        });
        job.processedCount += 1;
        if (result.hasUnresolvedGps) {
          hasUnresolvedGps = true;
        }

        if (result.mediaId && targetFolder) {
          const fKey = String(targetFolder._id);
          await syncMediaItemAutoAlbumMembership({
            folder: targetFolder,
            mediaId: result.mediaId,
            oldParentIds,
            newParentIds: file.parents || [],
            rootBySubfolderId: rootBySubfolderByFolder.get(fKey) || new Map(),
            firstLevelNameById: firstLevelNameByFolder.get(fKey) || new Map(),
          });
        }
      } catch (err) {
        if (err instanceof SyncCancelledError || signal?.aborted) {
          throw err;
        }
        job.failedCount += 1;
        if (job.errorLogs.length < 50) {
          job.errorLogs.push({
            fileId: file.id || undefined,
            fileName: file.name || undefined,
            message: (err as Error).message,
            at: new Date(),
          });
        }
      }
    }

    pageToken = changesRes.data.nextPageToken || undefined;
    if (changesRes.data.newStartPageToken) {
      newStartPageToken = changesRes.data.newStartPageToken;
    }
    await job.save();
  } while (pageToken);

  throwIfAborted(signal);

  if (newStartPageToken) {
    account.changesStartPageToken = newStartPageToken;
  }
  account.lastSyncedAt = new Date();
  await account.save();

  for (const lf of linkedFolders) {
    await refreshFolderCounts(lf._id);
    await LinkedFolder.updateOne(
      { _id: lf._id, syncStatus: { $ne: 'syncing' } },
      { $set: { syncStatus: 'completed', lastSyncedAt: new Date() } },
    );
  }
  if (hasUnresolvedGps) {
    enqueueBackgroundGeocoding(String(account.userId));
  }
}

export async function enqueueUserSync(
  userId: string,
  options: { folderId?: string; fullRescan?: boolean } = {},
): Promise<ISyncJob[]> {
  const prevLock = enqueueLocks.get(userId) || Promise.resolve([]);
  const nextLock = prevLock
    .catch(() => [])
    .then(() => enqueueUserSyncInternal(userId, options));
  enqueueLocks.set(userId, nextLock);
  try {
    return await nextLock;
  } finally {
    if (enqueueLocks.get(userId) === nextLock) {
      enqueueLocks.delete(userId);
    }
  }
}

async function enqueueUserSyncInternal(
  userId: string,
  options: { folderId?: string; fullRescan?: boolean } = {},
): Promise<ISyncJob[]> {
  if (!mongoose.isValidObjectId(userId)) return [];
  const userObjId = new mongoose.Types.ObjectId(userId);
  const folderFilter: Record<string, unknown> = { userId: userObjId, syncEnabled: true };
  if (options.folderId !== undefined) {
    if (!mongoose.isValidObjectId(options.folderId)) {
      return [];
    }
    folderFilter._id = new mongoose.Types.ObjectId(options.folderId);
    delete folderFilter.syncEnabled;
  }

  const folders = await LinkedFolder.find(folderFilter);
  if (folders.length === 0) return [];

  const activeJobs = await SyncJob.find({
    userId: userObjId,
    status: { $in: ['queued', 'running'] },
  })
    .select('googleAccountId linkedFolderId')
    .lean();

  const activeFolderIds = new Set(
    activeJobs.filter((j) => j.linkedFolderId).map((j) => String(j.linkedFolderId)),
  );
  const activeIncrementalAccounts = new Set(
    activeJobs.filter((j) => !j.linkedFolderId).map((j) => String(j.googleAccountId)),
  );

  const createdJobs: ISyncJob[] = [];
  const foldersByAccount = new Map<string, ILinkedFolder[]>();

  for (const f of folders) {
    const key = String(f.googleAccountId);
    const list = foldersByAccount.get(key) || [];
    list.push(f);
    foldersByAccount.set(key, list);
  }

  for (const [accountId, acctFolders] of foldersByAccount.entries()) {
    const account = await GoogleAccount.findOne({ _id: accountId, userId: userObjId });
    if (!account || account.status !== 'active') continue;

    const needsInitial = acctFolders.filter(
      (f) =>
        !f.lastSyncedAt ||
        options.fullRescan ||
        (f.subfolderDriveIds.length > 0 && (!f.firstLevelSubfolders || f.firstLevelSubfolders.length === 0)),
    );
    const incremental = acctFolders.filter(
      (f) => !needsInitial.includes(f) && !activeFolderIds.has(String(f._id)),
    );

    for (const folder of needsInitial) {
      if (activeFolderIds.has(String(folder._id))) {
        continue;
      }
      const job = await SyncJob.create({
        userId: userObjId,
        googleAccountId: account._id,
        linkedFolderId: folder._id,
        type: options.fullRescan ? 'manual' : 'initial',
        status: 'queued',
      });
      activeFolderIds.add(String(folder._id));
      createdJobs.push(job);
    }

    if (incremental.length > 0 && !activeIncrementalAccounts.has(accountId)) {
      const job = await SyncJob.create({
        userId: userObjId,
        googleAccountId: account._id,
        type: 'incremental',
        status: 'queued',
      });
      activeIncrementalAccounts.add(accountId);
      createdJobs.push(job);
    }
  }

  if (createdJobs.length > 0 && !activeUserSyncs.has(userId) && process.env.NODE_ENV !== 'test') {
    activeUserSyncs.add(userId);
    void processQueuedJobsForUser(userId).finally(() => {
      activeUserSyncs.delete(userId);
    });
  }

  return createdJobs;
}

export async function cancelSyncForFolder(folderId: string): Promise<void> {
  if (mongoose.isValidObjectId(folderId)) {
    await SyncJob.deleteMany({
      linkedFolderId: new mongoose.Types.ObjectId(folderId),
      status: 'queued',
    });
  }

  const runningMatches = Array.from(runningJobControllers.values()).filter(
    (entry) => entry.linkedFolderId === folderId,
  );
  if (runningMatches.length === 0) return;

  for (const entry of runningMatches) {
    entry.controller.abort();
  }
  await Promise.race([
    Promise.allSettled(runningMatches.map((entry) => entry.donePromise)),
    new Promise<void>((resolve) => setTimeout(resolve, 3000)),
  ]);
}

export async function cancelSyncForAccount(accountId: string): Promise<void> {
  if (mongoose.isValidObjectId(accountId)) {
    await SyncJob.deleteMany({
      googleAccountId: new mongoose.Types.ObjectId(accountId),
      status: 'queued',
    });
  }

  const runningMatches = Array.from(runningJobControllers.values()).filter(
    (entry) => entry.googleAccountId === accountId,
  );
  if (runningMatches.length === 0) return;

  for (const entry of runningMatches) {
    entry.controller.abort();
  }
  await Promise.race([
    Promise.allSettled(runningMatches.map((entry) => entry.donePromise)),
    new Promise<void>((resolve) => setTimeout(resolve, 3000)),
  ]);
}

async function processQueuedJobsForUser(userId: string): Promise<void> {
  const userObjId = new mongoose.Types.ObjectId(userId);

  while (true) {
    const job = await SyncJob.findOne({ userId: userObjId, status: 'queued' }).sort({
      createdAt: 1,
    });
    if (!job) break;

    job.status = 'running';
    job.startedAt = new Date();
    await job.save();
    console.log(
      `[sync] Starting ${job.type} job ${String(job._id)} for user ${userId} (recoveryAttempt=${job.recoveryAttempts || 0})`,
    );

    const jobIdStr = String(job._id);
    const controller = new AbortController();
    let resolveDone!: () => void;
    const donePromise = new Promise<void>((resolve) => {
      resolveDone = resolve;
    });
    runningJobControllers.set(jobIdStr, {
      userId,
      googleAccountId: String(job.googleAccountId),
      linkedFolderId: job.linkedFolderId ? String(job.linkedFolderId) : undefined,
      controller,
      donePromise,
    });

    try {
      const account = await GoogleAccount.findOne({
        _id: job.googleAccountId,
        userId: userObjId,
      });
      if (!account) {
        throw new Error('Connected Google account no longer exists');
      }

      if (job.linkedFolderId) {
        const folder = await LinkedFolder.findOne({
          _id: job.linkedFolderId,
          userId: userObjId,
        });
        if (folder) {
          await runInitialFolderSync(account, folder, job, controller.signal);
        } else {
          throw new SyncCancelledError('Linked folder no longer exists');
        }
      } else {
        const activeFolderJobs = await SyncJob.find({
          userId: userObjId,
          googleAccountId: account._id,
          linkedFolderId: { $ne: null },
          status: { $in: ['queued', 'running'] },
        })
          .select('linkedFolderId')
          .lean();
        const busyFolderIds = activeFolderJobs.map((j) => j.linkedFolderId);
        const folders = await LinkedFolder.find({
          userId: userObjId,
          googleAccountId: account._id,
          syncEnabled: true,
          lastSyncedAt: { $ne: null },
          ...(busyFolderIds.length > 0 ? { _id: { $nin: busyFolderIds } } : {}),
        });
        if (folders.length > 0) {
          await runIncrementalAccountSync(account, folders, job, controller.signal);
        }
      }

      if (controller.signal.aborted) {
        await SyncJob.deleteOne({ _id: job._id }).catch(() => undefined);
      } else {
        job.status = 'completed';
        job.completedAt = new Date();
        await job.save();
        console.log(
          `[sync] Completed job ${String(job._id)}: processed=${job.processedCount}, failed=${job.failedCount}`,
        );
      }
    } catch (err) {
      if (err instanceof SyncCancelledError || controller.signal.aborted) {
        await SyncJob.deleteOne({ _id: job._id }).catch(() => undefined);
        console.log(`[sync] Cancelled job ${String(job._id)}`);
      } else {
        job.status = 'failed';
        job.completedAt = new Date();
        job.errorLogs.push({ message: (err as Error).message, at: new Date() });
        await job.save();
        console.error(`[sync] Failed job ${String(job._id)}:`, (err as Error).message);

        if (job.linkedFolderId) {
          await LinkedFolder.updateOne(
            { _id: job.linkedFolderId },
            { $set: { syncStatus: 'error', lastError: (err as Error).message } },
          );
        }
      }
    } finally {
      runningJobControllers.delete(jobIdStr);
      resolveDone();
    }
  }
}

export async function recoverInterruptedSyncJobs(): Promise<void> {
  const interrupted = await SyncJob.find({ status: 'running' });

  const exhausted = interrupted.filter((j) => (j.recoveryAttempts || 0) >= MAX_SYNC_RECOVERY_ATTEMPTS);
  const recoverable = interrupted.filter((j) => (j.recoveryAttempts || 0) < MAX_SYNC_RECOVERY_ATTEMPTS);

  for (const job of exhausted) {
    job.status = 'failed';
    job.completedAt = new Date();
    job.errorLogs.push({
      message: 'Sync job was interrupted repeatedly across server restarts and paused to prevent crash loops.',
      at: new Date(),
    });
    await job.save();
    if (job.linkedFolderId) {
      await LinkedFolder.updateOne(
        { _id: job.linkedFolderId },
        {
          $set: {
            syncStatus: 'error',
            lastError: 'Sync interrupted repeatedly across restarts. Please trigger a manual resync.',
          },
        },
      );
    }
    console.warn(`[syncRecovery] Marked repeatedly interrupted job ${String(job._id)} as failed`);
  }

  if (recoverable.length > 0) {
    const recoverableIds = recoverable.map((j) => j._id);
    await SyncJob.updateMany(
      { _id: { $in: recoverableIds } },
      { $set: { status: 'queued' }, $inc: { recoveryAttempts: 1 } },
    );
  }

  const queuedJobs = await SyncJob.find({ status: 'queued' }).select('userId').lean();
  const userIds = Array.from(
    new Set([
      ...recoverable.map((j) => String(j.userId)),
      ...queuedJobs.map((j) => String(j.userId)),
    ]),
  );

  if (userIds.length > 0) {
    console.log(
      `[syncRecovery] Resuming ${queuedJobs.length} queued sync job(s) (${recoverable.length} recovered); starting in 15s`,
    );

    // Delay resuming sync briefly so HTTP startup and initial user requests remain fast and within 512MB RAM
    recoveryTimer = setTimeout(() => {
      recoveryTimer = null;
      for (const uid of userIds) {
        if (!activeUserSyncs.has(uid)) {
          activeUserSyncs.add(uid);
          void processQueuedJobsForUser(uid).finally(() => {
            activeUserSyncs.delete(uid);
          });
        }
      }
    }, 15_000);
    recoveryTimer.unref();
  }
}

export function startBackgroundSyncScheduler(): void {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(async () => {
    try {
      const users = await User.find({ 'syncSettings.autoSyncEnabled': true })
        .select('_id syncSettings')
        .lean();
      for (const u of users) {
        const hasActiveJob = await SyncJob.exists({
          userId: u._id,
          status: { $in: ['queued', 'running'] },
        });
        if (hasActiveJob) continue;

        const intervalMs = (u.syncSettings?.syncIntervalMinutes || 60) * 60_000;
        const lastJob = await SyncJob.findOne({ userId: u._id })
          .sort({ createdAt: -1 })
          .select('createdAt')
          .lean();
        if (!lastJob || Date.now() - new Date(lastJob.createdAt).getTime() >= intervalMs) {
          await enqueueUserSync(String(u._id));
        }
      }
    } catch (err) {
      console.error('[syncScheduler] Error:', (err as Error).message);
    }
  }, 5 * 60_000);
}

export function stopBackgroundSyncScheduler(): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
  if (recoveryTimer) {
    clearTimeout(recoveryTimer);
    recoveryTimer = null;
  }
  stopBackgroundGeocoding();
}

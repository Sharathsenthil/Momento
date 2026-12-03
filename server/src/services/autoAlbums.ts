import mongoose from 'mongoose';
import { Album, type IAlbum } from '../models/Album.js';
import { AlbumItem } from '../models/AlbumItem.js';
import type { ILinkedFolder } from '../models/LinkedFolder.js';
import { MediaFile } from '../models/MediaFile.js';

function sanitizeAlbumTitle(name: string): string {
  const trimmed = name.trim();
  return (trimmed || 'Untitled folder').slice(0, 120);
}

export async function ensureAutoSyncedAlbum(params: {
  userId: mongoose.Types.ObjectId;
  linkedFolderId: mongoose.Types.ObjectId;
  sourceDriveFolderId: string;
  title: string;
  spaceId?: mongoose.Types.ObjectId;
}): Promise<IAlbum> {
  const { userId, linkedFolderId, sourceDriveFolderId, title, spaceId } = params;
  const safeTitle = sanitizeAlbumTitle(title);

  const update: Record<string, unknown> = {
    $set: {
      title: safeTitle,
      isAutoSynced: true,
      ...(spaceId ? { spaceId } : {}),
    },
    $setOnInsert: {
      userId,
      linkedFolderId,
      sourceDriveFolderId,
    },
  };
  if (!spaceId) {
    update.$unset = { spaceId: 1 };
  }

  return Album.findOneAndUpdate(
    { userId, linkedFolderId, sourceDriveFolderId },
    update,
    { upsert: true, new: true },
  );
}

export async function addMediaToAutoSyncedAlbum(params: {
  userId: mongoose.Types.ObjectId;
  albumId: mongoose.Types.ObjectId;
  mediaIds: mongoose.Types.ObjectId[];
}): Promise<void> {
  const { userId, albumId, mediaIds } = params;
  if (mediaIds.length === 0) return;

  const currentMax = await AlbumItem.findOne({ albumId })
    .sort({ order: -1 })
    .select('order')
    .lean();
  let nextOrder = (currentMax?.order ?? -1) + 1;
  const now = new Date();

  await AlbumItem.bulkWrite(
    mediaIds.map((mediaId) => ({
      updateOne: {
        filter: { albumId, mediaId },
        update: {
          $setOnInsert: {
            userId,
            albumId,
            mediaId,
            order: nextOrder++,
            addedAt: now,
          },
        },
        upsert: true,
      },
    })),
  );

  await Album.updateOne({ _id: albumId }, { $set: { updatedAt: now } });
}

export async function reconcileFolderAutoAlbums(params: {
  folder: ILinkedFolder;
  discoveredByFirstLevel: Map<string, { name: string; mediaIds: mongoose.Types.ObjectId[] }>;
}): Promise<void> {
  const { folder, discoveredByFirstLevel } = params;
  const activeSourceIds = new Set<string>();

  for (const [sourceDriveFolderId, info] of discoveredByFirstLevel.entries()) {
    // Deduplicate mediaIds in case a file appears under multiple pages/paths
    const uniqueIds = Array.from(
      new Map(info.mediaIds.map((id) => [String(id), id])).values(),
    );
    if (uniqueIds.length === 0) continue;

    activeSourceIds.add(sourceDriveFolderId);
    const album = await ensureAutoSyncedAlbum({
      userId: folder.userId,
      linkedFolderId: folder._id,
      sourceDriveFolderId,
      title: info.name,
      spaceId: folder.spaceId,
    });

    await addMediaToAutoSyncedAlbum({
      userId: folder.userId,
      albumId: album._id,
      mediaIds: uniqueIds,
    });

    // Remove items belonging to this linked folder that moved out of this 1st-level subfolder
    const existingItems = await AlbumItem.find({ albumId: album._id })
      .select('mediaId')
      .lean();
    const keepSet = new Set(uniqueIds.map(String));
    const candidateRemoveIds = existingItems
      .map((i) => i.mediaId)
      .filter((mid) => !keepSet.has(String(mid)));

    if (candidateRemoveIds.length > 0) {
      const folderOwnedRemoved = await MediaFile.find({
        _id: { $in: candidateRemoveIds },
        folderIds: folder._id,
      })
        .select('_id')
        .lean();
      if (folderOwnedRemoved.length > 0) {
        const removeIds = folderOwnedRemoved.map((m) => m._id);
        await AlbumItem.deleteMany({ albumId: album._id, mediaId: { $in: removeIds } });
        if (album.coverMediaId && removeIds.some((id) => String(id) === String(album.coverMediaId))) {
          await Album.updateOne({ _id: album._id }, { $unset: { coverMediaId: 1 } });
        }
      }
    }
  }

  // Delete auto-synced albums for subfolders that were removed or no longer contain media
  const existingAutoAlbums = await Album.find({
    userId: folder.userId,
    linkedFolderId: folder._id,
    isAutoSynced: true,
  })
    .select('_id sourceDriveFolderId')
    .lean();

  const staleAlbumIds = existingAutoAlbums
    .filter((a) => !a.sourceDriveFolderId || !activeSourceIds.has(a.sourceDriveFolderId))
    .map((a) => a._id);

  if (staleAlbumIds.length > 0) {
    await Promise.all([
      AlbumItem.deleteMany({ albumId: { $in: staleAlbumIds } }),
      Album.deleteMany({ _id: { $in: staleAlbumIds } }),
    ]);
  }
}

export async function syncMediaItemAutoAlbumMembership(params: {
  folder: ILinkedFolder;
  mediaId: mongoose.Types.ObjectId;
  oldParentIds: string[];
  newParentIds: string[];
  rootBySubfolderId: Map<string, string>;
  firstLevelNameById: Map<string, string>;
}): Promise<void> {
  const { folder, mediaId, oldParentIds, newParentIds, rootBySubfolderId, firstLevelNameById } =
    params;

  const oldFirstLevelId = oldParentIds
    .map((pid) => rootBySubfolderId.get(pid))
    .find((id): id is string => Boolean(id));
  const newFirstLevelId = newParentIds
    .map((pid) => rootBySubfolderId.get(pid))
    .find((id): id is string => Boolean(id));

  if (oldFirstLevelId && oldFirstLevelId !== newFirstLevelId) {
    const oldAlbum = await Album.findOne({
      userId: folder.userId,
      linkedFolderId: folder._id,
      sourceDriveFolderId: oldFirstLevelId,
      isAutoSynced: true,
    });
    if (oldAlbum) {
      await AlbumItem.deleteOne({ albumId: oldAlbum._id, mediaId });
      if (oldAlbum.coverMediaId && String(oldAlbum.coverMediaId) === String(mediaId)) {
        await Album.updateOne({ _id: oldAlbum._id }, { $unset: { coverMediaId: 1 } });
      }
      const remaining = await AlbumItem.countDocuments({ albumId: oldAlbum._id });
      if (remaining === 0) {
        await Album.deleteOne({ _id: oldAlbum._id });
      }
    }
  }

  if (newFirstLevelId) {
    const folderName = firstLevelNameById.get(newFirstLevelId) || 'Untitled folder';
    const album = await ensureAutoSyncedAlbum({
      userId: folder.userId,
      linkedFolderId: folder._id,
      sourceDriveFolderId: newFirstLevelId,
      title: folderName,
      spaceId: folder.spaceId,
    });
    await addMediaToAutoSyncedAlbum({
      userId: folder.userId,
      albumId: album._id,
      mediaIds: [mediaId],
    });
  }
}

export async function renameAutoSyncedAlbum(params: {
  userId: mongoose.Types.ObjectId;
  linkedFolderId: mongoose.Types.ObjectId;
  sourceDriveFolderId: string;
  title: string;
}): Promise<void> {
  await Album.updateOne(
    {
      userId: params.userId,
      linkedFolderId: params.linkedFolderId,
      sourceDriveFolderId: params.sourceDriveFolderId,
      isAutoSynced: true,
    },
    { $set: { title: sanitizeAlbumTitle(params.title) } },
  );
}

export async function deleteAutoSyncedAlbumBySource(params: {
  userId: mongoose.Types.ObjectId;
  linkedFolderId: mongoose.Types.ObjectId;
  sourceDriveFolderId: string;
}): Promise<void> {
  const album = await Album.findOne({
    userId: params.userId,
    linkedFolderId: params.linkedFolderId,
    sourceDriveFolderId: params.sourceDriveFolderId,
    isAutoSynced: true,
  })
    .select('_id')
    .lean();

  if (!album) return;
  await Promise.all([
    AlbumItem.deleteMany({ albumId: album._id }),
    Album.deleteOne({ _id: album._id }),
  ]);
}

export async function syncAutoAlbumsSpace(params: {
  userId: mongoose.Types.ObjectId | string;
  linkedFolderId: mongoose.Types.ObjectId;
  spaceId?: mongoose.Types.ObjectId;
}): Promise<void> {
  const userObjId =
    typeof params.userId === 'string' ? new mongoose.Types.ObjectId(params.userId) : params.userId;
  const update = params.spaceId
    ? { $set: { spaceId: params.spaceId } }
    : { $unset: { spaceId: 1 } };
  await Album.updateMany(
    { userId: userObjId, linkedFolderId: params.linkedFolderId, isAutoSynced: true },
    update,
  );
}

export async function deleteAutoSyncedAlbumsForFolders(
  userId: mongoose.Types.ObjectId | string,
  linkedFolderIds: mongoose.Types.ObjectId[],
): Promise<void> {
  if (linkedFolderIds.length === 0) return;
  const userObjId = typeof userId === 'string' ? new mongoose.Types.ObjectId(userId) : userId;

  const autoAlbums = await Album.find({
    userId: userObjId,
    linkedFolderId: { $in: linkedFolderIds },
    isAutoSynced: true,
  })
    .select('_id')
    .lean();

  if (autoAlbums.length === 0) return;
  const albumIds = autoAlbums.map((a) => a._id);
  await Promise.all([
    AlbumItem.deleteMany({ albumId: { $in: albumIds } }),
    Album.deleteMany({ _id: { $in: albumIds } }),
  ]);
}

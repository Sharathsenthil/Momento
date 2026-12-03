import mongoose, { type FilterQuery } from 'mongoose';
import { AppError } from '../middleware/security.js';
import { LinkedFolder } from '../models/LinkedFolder.js';
import type { IMediaFile } from '../models/MediaFile.js';
import { Space, type ISpace, type SpaceMemberRole } from '../models/Space.js';

export async function assertSpaceMembership(
  spaceId: string,
  userId: string,
  allowedRoles?: SpaceMemberRole[],
): Promise<{ space: ISpace; role: SpaceMemberRole }> {
  if (!mongoose.isValidObjectId(spaceId)) {
    throw new AppError(404, 'SPACE_NOT_FOUND', 'Collaborative space not found');
  }

  const space = await Space.findById(spaceId);
  if (!space) {
    throw new AppError(404, 'SPACE_NOT_FOUND', 'Collaborative space not found');
  }

  const member = space.members.find((m) => String(m.userId) === userId);
  if (!member) {
    throw new AppError(404, 'SPACE_NOT_FOUND', 'Collaborative space not found');
  }

  if (allowedRoles && !allowedRoles.includes(member.role)) {
    throw new AppError(403, 'FORBIDDEN', 'Insufficient permissions in this collaborative space');
  }

  return { space, role: member.role };
}

export async function resolveMediaScope(
  userId: string,
  spaceId?: string,
): Promise<{
  baseFilter: FilterQuery<IMediaFile>;
  folderNameMap: Map<string, string>;
  spaceFolderIds?: mongoose.Types.ObjectId[];
}> {
  const userObjId = new mongoose.Types.ObjectId(userId);

  if (!spaceId) {
    const folders = await LinkedFolder.find({ userId: userObjId })
      .select('_id displayLabel')
      .lean();
    return {
      baseFilter: { userId: userObjId, isTrashedInDrive: { $ne: true } },
      folderNameMap: new Map(folders.map((f) => [String(f._id), f.displayLabel])),
    };
  }

  const { space } = await assertSpaceMembership(spaceId, userId);
  const spaceFolders = await LinkedFolder.find({ spaceId: space._id })
    .select('_id displayLabel')
    .lean();
  const spaceFolderIds = spaceFolders.map((f) => f._id);

  return {
    baseFilter: {
      folderIds: { $in: spaceFolderIds },
      isTrashedInDrive: { $ne: true },
    },
    folderNameMap: new Map(spaceFolders.map((f) => [String(f._id), f.displayLabel])),
    spaceFolderIds,
  };
}

export async function canUserAccessMedia(
  userId: string,
  media: { userId: mongoose.Types.ObjectId | string; folderIds: (mongoose.Types.ObjectId | string)[] },
): Promise<boolean> {
  if (String(media.userId) === userId) {
    return true;
  }

  if (!media.folderIds || media.folderIds.length === 0) {
    return false;
  }

  const sharedFolders = await LinkedFolder.find({
    _id: { $in: media.folderIds },
    spaceId: { $ne: null },
  })
    .select('spaceId')
    .lean();

  if (sharedFolders.length === 0) {
    return false;
  }

  const spaceIds = sharedFolders
    .map((f) => f.spaceId)
    .filter((id): id is mongoose.Types.ObjectId => Boolean(id));

  const membership = await Space.exists({
    _id: { $in: spaceIds },
    'members.userId': new mongoose.Types.ObjectId(userId),
  });

  return Boolean(membership);
}

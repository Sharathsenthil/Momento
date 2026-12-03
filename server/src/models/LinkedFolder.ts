import mongoose, { Schema, type Document } from 'mongoose';

export type FolderSyncStatus = 'idle' | 'syncing' | 'completed' | 'error';

export interface IFirstLevelSubfolder {
  driveFolderId: string;
  name: string;
}

export interface ISubfolderRootMapping {
  driveFolderId: string;
  firstLevelDriveFolderId: string;
}

export interface ILinkedFolder extends Document {
  userId: mongoose.Types.ObjectId;
  googleAccountId: mongoose.Types.ObjectId;
  driveFolderId: string;
  driveFolderName: string;
  displayLabel: string;
  parentDriveFolderId?: string;
  spaceId?: mongoose.Types.ObjectId;
  subfolderDriveIds: string[];
  firstLevelSubfolders: IFirstLevelSubfolder[];
  subfolderRoots: ISubfolderRootMapping[];
  syncEnabled: boolean;
  syncStatus: FolderSyncStatus;
  lastSyncedAt?: Date;
  lastError?: string;
  imageCount: number;
  videoCount: number;
  linkedAt: Date;
  updatedAt: Date;
  toDTO(googleAccountEmail?: string, spaceName?: string): {
    id: string;
    googleAccountId: string;
    googleAccountEmail?: string;
    driveFolderId: string;
    driveFolderName: string;
    displayLabel: string;
    parentDriveFolderId?: string;
    spaceId?: string;
    spaceName?: string;
    syncEnabled: boolean;
    syncStatus: FolderSyncStatus;
    lastSyncedAt?: Date;
    lastError?: string;
    imageCount: number;
    videoCount: number;
    linkedAt: Date;
  };
}

const linkedFolderSchema = new Schema<ILinkedFolder>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    googleAccountId: {
      type: Schema.Types.ObjectId,
      ref: 'GoogleAccount',
      required: true,
      index: true,
    },
    driveFolderId: { type: String, required: true },
    driveFolderName: { type: String, required: true, trim: true },
    displayLabel: { type: String, required: true, trim: true, maxlength: 120 },
    parentDriveFolderId: { type: String },
    spaceId: { type: Schema.Types.ObjectId, ref: 'Space', index: true },
    subfolderDriveIds: { type: [String], default: [] },
    firstLevelSubfolders: {
      type: [
        new Schema<IFirstLevelSubfolder>(
          {
            driveFolderId: { type: String, required: true },
            name: { type: String, required: true, trim: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    subfolderRoots: {
      type: [
        new Schema<ISubfolderRootMapping>(
          {
            driveFolderId: { type: String, required: true },
            firstLevelDriveFolderId: { type: String, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    syncEnabled: { type: Boolean, default: true },
    syncStatus: {
      type: String,
      enum: ['idle', 'syncing', 'completed', 'error'],
      default: 'idle',
    },
    lastSyncedAt: { type: Date },
    lastError: { type: String },
    imageCount: { type: Number, default: 0 },
    videoCount: { type: Number, default: 0 },
    linkedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

linkedFolderSchema.index({ userId: 1, googleAccountId: 1, driveFolderId: 1 }, { unique: true });

linkedFolderSchema.methods.toDTO = function toDTO(
  googleAccountEmail?: string,
  spaceName?: string,
) {
  return {
    id: String(this._id),
    googleAccountId: String(this.googleAccountId),
    googleAccountEmail,
    driveFolderId: this.driveFolderId,
    driveFolderName: this.driveFolderName,
    displayLabel: this.displayLabel,
    parentDriveFolderId: this.parentDriveFolderId,
    spaceId: this.spaceId ? String(this.spaceId) : undefined,
    spaceName,
    syncEnabled: this.syncEnabled,
    syncStatus: this.syncStatus,
    lastSyncedAt: this.lastSyncedAt,
    lastError: this.lastError,
    imageCount: this.imageCount,
    videoCount: this.videoCount,
    linkedAt: this.linkedAt,
  };
};

export const LinkedFolder = mongoose.model<ILinkedFolder>('LinkedFolder', linkedFolderSchema);

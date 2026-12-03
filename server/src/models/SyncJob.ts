import mongoose, { Schema, type Document } from 'mongoose';

export type SyncJobType = 'initial' | 'incremental' | 'manual';
export type SyncJobStatus = 'queued' | 'running' | 'completed' | 'failed';

export interface ISyncJob extends Document {
  userId: mongoose.Types.ObjectId;
  googleAccountId: mongoose.Types.ObjectId;
  linkedFolderId?: mongoose.Types.ObjectId;
  type: SyncJobType;
  status: SyncJobStatus;
  checkpointPageToken?: string;
  totalDiscovered: number;
  processedCount: number;
  failedCount: number;
  recoveryAttempts: number;
  errorLogs: {
    fileId?: string;
    fileName?: string;
    message: string;
    at: Date;
  }[];
  startedAt?: Date;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const syncJobSchema = new Schema<ISyncJob>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    googleAccountId: { type: Schema.Types.ObjectId, ref: 'GoogleAccount', required: true },
    linkedFolderId: { type: Schema.Types.ObjectId, ref: 'LinkedFolder' },
    type: { type: String, enum: ['initial', 'incremental', 'manual'], default: 'initial' },
    status: {
      type: String,
      enum: ['queued', 'running', 'completed', 'failed'],
      default: 'queued',
    },
    checkpointPageToken: { type: String },
    totalDiscovered: { type: Number, default: 0 },
    processedCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },
    recoveryAttempts: { type: Number, default: 0 },
    errorLogs: {
      type: [
        {
          fileId: String,
          fileName: String,
          message: String,
          at: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    startedAt: { type: Date },
    completedAt: { type: Date },
  },
  { timestamps: true },
);

syncJobSchema.index({ userId: 1, createdAt: -1 });
syncJobSchema.index({ status: 1, updatedAt: -1 });

export const SyncJob = mongoose.model<ISyncJob>('SyncJob', syncJobSchema);

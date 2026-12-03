import mongoose, { Schema, type Document } from 'mongoose';

export type GoogleAccountStatus = 'active' | 'expired' | 'revoked';

export interface IGoogleAccount extends Document {
  userId: mongoose.Types.ObjectId;
  googleUserId: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  encryptedRefreshToken: string;
  encryptedAccessToken?: string;
  tokenExpiry?: Date;
  scopes: string[];
  status: GoogleAccountStatus;
  changesStartPageToken?: string;
  lastSyncedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
  toSafeSummary(): {
    id: string;
    googleUserId: string;
    email: string;
    displayName: string;
    avatarUrl?: string;
    scopes: string[];
    status: GoogleAccountStatus;
    lastSyncedAt?: Date;
    createdAt: Date;
  };
}

const googleAccountSchema = new Schema<IGoogleAccount>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    googleUserId: { type: String, required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    displayName: { type: String, required: true, trim: true },
    avatarUrl: { type: String },
    encryptedRefreshToken: { type: String, required: true },
    encryptedAccessToken: { type: String },
    tokenExpiry: { type: Date },
    scopes: { type: [String], default: [] },
    status: { type: String, enum: ['active', 'expired', 'revoked'], default: 'active' },
    changesStartPageToken: { type: String },
    lastSyncedAt: { type: Date },
  },
  { timestamps: true },
);

googleAccountSchema.index({ userId: 1, googleUserId: 1 }, { unique: true });

googleAccountSchema.methods.toSafeSummary = function toSafeSummary() {
  return {
    id: String(this._id),
    googleUserId: this.googleUserId,
    email: this.email,
    displayName: this.displayName,
    avatarUrl: this.avatarUrl,
    scopes: this.scopes,
    status: this.status,
    lastSyncedAt: this.lastSyncedAt,
    createdAt: this.createdAt,
  };
};

export const GoogleAccount = mongoose.model<IGoogleAccount>('GoogleAccount', googleAccountSchema);

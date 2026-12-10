import mongoose, { Schema, type Document } from 'mongoose';

export type ThemePreference = 'light' | 'dark' | 'system' | 'love';
export type SortPreference = 'desc' | 'asc';

export interface IUser extends Document {
  displayName: string;
  email: string;
  passwordHash?: string;
  avatarUrl?: string;
  authProviders: ('local' | 'google')[];
  googleSubjectId?: string;
  preferences: {
    theme: ThemePreference;
    sortOrder: SortPreference;
  };
  syncSettings: {
    autoSyncEnabled: boolean;
    syncIntervalMinutes: number;
  };
  appLock: {
    enabled: boolean;
    pinHash?: string;
    pinLength: 4 | 6;
    autoLockSeconds: number;
    recoveryCodeHash?: string;
    failedAttempts: number;
    lockedUntil?: Date;
  };
  passkeyHash?: string;
  refreshTokenHashes: string[];
  resetPasswordTokenHash?: string;
  resetPasswordExpiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
  toSafeProfile(): {
    id: string;
    displayName: string;
    email: string;
    avatarUrl?: string;
    authProviders: ('local' | 'google')[];
    preferences: {
      theme: ThemePreference;
      sortOrder: SortPreference;
    };
    syncSettings: {
      autoSyncEnabled: boolean;
      syncIntervalMinutes: number;
    };
    appLock: {
      enabled: boolean;
      pinLength: 4 | 6;
      autoLockSeconds: number;
      hasRecoveryCode: boolean;
      lockedUntil: Date | null;
    };
    hasPasskey: boolean;
    createdAt: Date;
    updatedAt: Date;
  };
}

const userSchema = new Schema<IUser>(
  {
    displayName: { type: String, required: true, trim: true, maxlength: 80 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    passwordHash: { type: String },
    avatarUrl: { type: String, maxlength: 2048 },
    authProviders: {
      type: [String],
      enum: ['local', 'google'],
      default: ['local'],
    },
    googleSubjectId: { type: String, sparse: true, index: true },
    preferences: {
      theme: { type: String, enum: ['light', 'dark', 'system', 'love'], default: 'system' },
      sortOrder: { type: String, enum: ['desc', 'asc'], default: 'desc' },
    },
    syncSettings: {
      autoSyncEnabled: { type: Boolean, default: true },
      syncIntervalMinutes: { type: Number, default: 60, min: 5, max: 1440 },
    },
    appLock: {
      enabled: { type: Boolean, default: false },
      pinHash: { type: String },
      pinLength: { type: Number, enum: [4, 6], default: 4 },
      autoLockSeconds: { type: Number, default: 60 },
      recoveryCodeHash: { type: String },
      failedAttempts: { type: Number, default: 0 },
      lockedUntil: { type: Date },
    },
    passkeyHash: { type: String },
    refreshTokenHashes: { type: [String], default: [] },
    resetPasswordTokenHash: { type: String },
    resetPasswordExpiresAt: { type: Date },
  },
  { timestamps: true },
);

userSchema.methods.toSafeProfile = function toSafeProfile() {
  return {
    id: String(this._id),
    displayName: this.displayName,
    email: this.email,
    avatarUrl: this.avatarUrl,
    authProviders: this.authProviders,
    preferences: this.preferences,
    syncSettings: this.syncSettings,
    appLock: {
      enabled: this.appLock?.enabled ?? false,
      pinLength: (this.appLock?.pinLength === 6 ? 6 : 4) as 4 | 6,
      autoLockSeconds: this.appLock?.autoLockSeconds ?? 60,
      hasRecoveryCode: Boolean(this.passkeyHash || this.appLock?.recoveryCodeHash),
      lockedUntil: this.appLock?.lockedUntil ?? null,
    },
    hasPasskey: Boolean(this.passkeyHash || this.appLock?.recoveryCodeHash),
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export const User = mongoose.model<IUser>('User', userSchema);

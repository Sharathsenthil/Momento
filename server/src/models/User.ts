import mongoose, { Schema, type Document } from 'mongoose';

export type ThemePreference = 'light' | 'dark' | 'system';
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
      theme: { type: String, enum: ['light', 'dark', 'system'], default: 'system' },
      sortOrder: { type: String, enum: ['desc', 'asc'], default: 'desc' },
    },
    syncSettings: {
      autoSyncEnabled: { type: Boolean, default: true },
      syncIntervalMinutes: { type: Number, default: 60, min: 5, max: 1440 },
    },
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
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

export const User = mongoose.model<IUser>('User', userSchema);

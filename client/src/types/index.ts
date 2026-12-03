export type ThemePreference = 'light' | 'dark' | 'system';
export type SortOrder = 'desc' | 'asc';

export interface UserProfile {
  id: string;
  displayName: string;
  email: string;
  avatarUrl?: string;
  authProviders: ('local' | 'google')[];
  preferences: {
    theme: ThemePreference;
    sortOrder: SortOrder;
  };
  syncSettings: {
    autoSyncEnabled: boolean;
    syncIntervalMinutes: number;
  };
  createdAt: string;
  updatedAt: string;
}

export interface ProfileStats {
  connectedAccountsCount: number;
  linkedFoldersCount: number;
  indexedMediaCount: number;
}

export interface GoogleAccountSummary {
  id: string;
  googleUserId: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  scopes: string[];
  status: 'active' | 'expired' | 'revoked';
  lastSyncedAt?: string;
  createdAt: string;
}

export interface LinkedFolder {
  id: string;
  googleAccountId: string;
  googleAccountEmail?: string;
  driveFolderId: string;
  driveFolderName: string;
  displayLabel: string;
  parentDriveFolderId?: string;
  syncEnabled: boolean;
  syncStatus: 'idle' | 'syncing' | 'completed' | 'error';
  lastSyncedAt?: string;
  lastError?: string;
  imageCount: number;
  videoCount: number;
  linkedAt: string;
}

export interface MediaFileItem {
  id: string;
  googleAccountId: string;
  driveFileId: string;
  fileName: string;
  mimeType: string;
  mediaType: 'image' | 'video';
  fileSize: number;
  captureDate: string;
  captureTimeZoneOffset?: string;
  captureDateSource: string;
  isDateEstimated: boolean;
  width?: number;
  height?: number;
  durationSeconds?: number;
  camera?: {
    make?: string;
    model?: string;
    lensModel?: string;
    exposureTime?: string;
    fNumber?: number;
    iso?: number;
    focalLength?: string;
  };
  gps?: {
    latitude: number;
    longitude: number;
    altitude?: number;
    country?: string;
    state?: string;
    city?: string;
    locationName?: string;
  };
  folderIds: string[];
  folderLabels?: string[];
  isFavorite: boolean;
  webViewLink?: string;
  indexedAt: string;
}

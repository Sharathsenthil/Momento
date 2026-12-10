export type ThemePreference = 'light' | 'dark' | 'system' | 'love';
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
  appLock?: {
    enabled: boolean;
    pinLength: 4 | 6;
    autoLockSeconds: number;
    hasRecoveryCode: boolean;
    lockedUntil: string | null;
  };
  hasPasskey?: boolean;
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
  spaceId?: string;
  spaceName?: string;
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

export type SpaceRole = 'owner' | 'contributor' | 'viewer';

export interface SpaceMember {
  userId: string;
  displayName: string;
  email: string;
  avatarUrl?: string;
  role: SpaceRole;
  joinedAt: string;
}

export interface CollaborativeSpace {
  id: string;
  name: string;
  description?: string;
  ownerId: string;
  ownerTheme?: ThemePreference;
  myRole: SpaceRole;
  sharedFolderCount: number;
  sharedFolders?: SharedFolderSummary[];
  sentInvites?: { id: string; invitedEmail: string; role: 'contributor' | 'viewer' }[];
  members: SpaceMember[];
  createdAt: string;
}

export interface SpaceInvite {
  id: string;
  spaceId: string;
  spaceName: string;
  spaceDescription?: string;
  invitedByName: string;
  invitedByEmail: string;
  role: 'contributor' | 'viewer';
  createdAt: string;
}

export interface SharedFolderSummary {
  id: string;
  displayLabel: string;
  driveFolderName: string;
  imageCount: number;
  videoCount: number;
  syncStatus: string;
  syncEnabled?: boolean;
  lastSyncedAt?: string;
  ownerName: string;
  ownerEmail?: string;
  googleAccountEmail?: string;
  isMine: boolean;
  spaceId: string;
  spaceName: string;
}

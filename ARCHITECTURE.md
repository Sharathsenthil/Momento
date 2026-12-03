# DriveLens — System Architecture & Implementation Blueprint

## 1. Repository Structure

```text
DriveLens/
├── PROJECT_SPEC.md          # Complete project requirements specification
├── ARCHITECTURE.md          # System architecture, schemas, API & security design
├── .env.example             # Environment variable template
├── package.json             # Monorepo scripts (dev, build, typecheck, test)
├── client/                  # React + TypeScript + Vite + Tailwind + ShadcnUI
│   ├── src/
│   │   ├── components/      # UI & feature components (layout, timeline, viewer, map, folders)
│   │   ├── hooks/           # TanStack Query hooks & auth state
│   │   ├── lib/             # API client, utils, formatting
│   │   ├── pages/           # Route views (Timeline, Albums, Folders, Locations, Videos, Settings)
│   │   └── types/           # Shared frontend TypeScript interfaces
│   └── ...
└── server/                  # Node.js + Express + TypeScript + Mongoose
    ├── src/
    │   ├── config/          # Env validation, DB connection, OAuth client config
    │   ├── middleware/      # Auth (JWT cookies), CSRF, rate limiting, error handling
    │   ├── models/          # Mongoose schemas & compound indexes
    │   ├── routes/          # Modular REST API routers
    │   ├── services/        # Google Drive v3, ExifTool, Sharp, FFprobe, Reverse Geocoder
    │   ├── workers/         # Resumable sync engine & background job runner
    │   └── utils/           # AES-256-GCM token encryption, retry/backoff, logging
    └── tests/               # Vitest + Supertest + mongodb-memory-server integration tests
```

---

## 2. Google OAuth 2.0 Scope Analysis & Security Strategy

### Authentication vs. Drive Linking Separation
1. **User Sign-In / Sign-Up (Profile Auth)**:
   - Supports Email/Password (`bcryptjs` cost 12) and Google Sign-In (`openid email profile`).
   - Issues short-lived HTTP-only `access_token` JWT (15m) + rotating HTTP-only `refresh_token` JWT (7d) cookies with `SameSite=Lax`, `HttpOnly`, and `Secure` (in production).
2. **Connecting Google Drive Accounts (`googleAccounts`)**:
   - Uses separate OAuth consent flow with `access_type=offline` and `prompt=consent` so each user can connect **multiple independent Google accounts** without overwriting their active DriveLens session.
   - **Scope Selection (`drive.readonly` vs `drive.file`)**:
     - `drive.file` only grants access to files created or explicitly opened by the app via Google Picker, which does **not** allow arbitrary parent/child folder browsing, recursive discovery of existing nested photos/videos, or incremental scanning via the Google Drive Changes API across pre-existing folders.
     - Therefore, DriveLens uses **`https://www.googleapis.com/auth/drive.readonly`** combined with `openid email profile`.
     - **Verification Note**: `drive.readonly` is a Google Restricted Scope. During development/testing, add user emails as **Test Users** in the Google Cloud OAuth Consent Screen; for public production distribution, Google OAuth App Verification + CASA Tier 2 security assessment is required.
   - **Credential Protection**:
     - OAuth `refresh_token` and `access_token` are encrypted at rest with **AES-256-GCM** using `TOKEN_ENCRYPTION_KEY` before saving to MongoDB.
     - Tokens are **never** serialized in API responses or sent to the React client.
     - Media thumbnails and full-resolution streams are proxied through authenticated backend endpoints (`/api/media/:id/thumbnail`, `/api/media/:id/content`) that verify `media.userId === req.user.id` before streaming from Drive or local disk cache.

---

## 3. MongoDB Collections & Indexes

1. **`users`**
   - `_id`, `displayName`, `email` (unique index), `passwordHash`, `avatarUrl`, `authProviders` (`local` / `google`), `preferences` (`theme`, `sortOrder`), `syncSettings`, `resetPasswordTokenHash`, `resetPasswordExpiresAt`, `createdAt`, `updatedAt`
2. **`googleAccounts`**
   - `_id`, `userId` (index), `googleUserId`, `email`, `displayName`, `avatarUrl`, `encryptedRefreshToken`, `encryptedAccessToken`, `tokenExpiry`, `scopes`, `status` (`active` | `expired` | `revoked`), `changesStartPageToken`, `lastSyncedAt`
   - Unique compound index: `{ userId: 1, googleUserId: 1 }`
3. **`linkedFolders`**
   - `_id`, `userId` (index), `googleAccountId` (index), `driveFolderId`, `driveFolderName`, `displayLabel`, `parentDriveFolderId`, `syncEnabled`, `syncStatus` (`idle` | `syncing` | `completed` | `error`), `lastSyncedAt`, `lastError`, `imageCount`, `videoCount`, `linkedAt`
   - Unique compound index: `{ userId: 1, googleAccountId: 1, driveFolderId: 1 }`
4. **`mediaFiles`**
   - `_id`, `userId`, `googleAccountId`, `driveFileId`, `fileName`, `mimeType`, `mediaType` (`image` | `video`), `fileSize`, `driveCreatedTime`, `driveModifiedTime`, `captureDate`, `captureTimeZoneOffset`, `captureDateSource` (`EXIF_DateTimeOriginal` | `EXIF_CreateDate` | `EXIF_Other` | `Drive_createdTime` | `Drive_modifiedTime`), `isDateEstimated`, `width`, `height`, `orientation`, `durationSeconds`, `camera` (`make`, `model`, `lensModel`, `exposureTime`, `fNumber`, `iso`, `focalLength`), `gps` (`latitude`, `longitude`, `altitude`, `country`, `state`, `city`, `locationName`), `folderIds` (`[ObjectId]`), `driveParentIds` (`[String]`), `thumbnailPath`, `driveHasThumbnail`, `isTrashedInDrive`, `indexedAt`, `updatedAt`
   - **Deduplication unique index**: `{ userId: 1, googleAccountId: 1, driveFileId: 1 }`
   - **Timeline query index**: `{ userId: 1, captureDate: -1, _id: -1 }`
   - **Folder filter index**: `{ userId: 1, folderIds: 1, captureDate: -1 }`
   - **Recently added index**: `{ userId: 1, indexedAt: -1 }`
   - **Location query index**: `{ userId: 1, 'gps.latitude': 1, 'gps.longitude': 1 }`
   - **Search text/facet index**: `{ userId: 1, mediaType: 1, 'camera.make': 1, 'camera.model': 1, 'gps.country': 1, 'gps.city': 1 }`
5. **`albums`**
   - `_id`, `userId` (index), `title`, `description`, `coverMediaId`, `createdAt`, `updatedAt`
6. **`albumItems`**
   - `_id`, `userId`, `albumId`, `mediaId`, `order`, `addedAt`
   - Unique index: `{ albumId: 1, mediaId: 1 }`, Sort index: `{ albumId: 1, order: 1 }`
7. **`favorites`**
   - `_id`, `userId`, `mediaId`, `createdAt`
   - Unique index: `{ userId: 1, mediaId: 1 }`
8. **`syncJobs`**
   - `_id`, `userId`, `googleAccountId`, `linkedFolderId`, `type` (`initial` | `incremental` | `manual`), `status` (`queued` | `running` | `completed` | `failed`), `checkpointPageToken`, `totalDiscovered`, `processedCount`, `failedCount`, `errorLogs`, `startedAt`, `completedAt`
   - Index: `{ userId: 1, createdAt: -1 }`
9. **`locationCache`**
   - `_id`, `coordKey` (rounded 4 decimal places `lat,lng`, unique index), `latitude`, `longitude`, `country`, `state`, `city`, `locationName`, `cachedAt`
10. **`auditLogs`**
    - `_id`, `userId`, `action`, `metadata`, `ip`, `createdAt`

---

## 4. Core REST API Surface (`/api`)

- **Auth & Profile**: `/api/auth/register`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/refresh`, `/api/auth/forgot-password`, `/api/auth/reset-password`, `/api/auth/google`, `/api/auth/google/callback`, `/api/profile` (GET/PATCH/DELETE)
- **Google Accounts**: `/api/google-accounts`, `/api/google-accounts/connect`, `/api/google-accounts/callback`, `/api/google-accounts/:id` (DELETE disconnect + revoke)
- **Drive Folders**: `/api/drive/accounts/:accountId/folders` (browse parent/child), `/api/folders` (GET/POST link), `/api/folders/:id` (PATCH rename/toggle sync, DELETE unlink)
- **Media & Timeline**: `/api/media/timeline` (cursor-paginated + year/month facets), `/api/media/search` (advanced multi-filter), `/api/media/:id` (metadata), `/api/media/:id/thumbnail`, `/api/media/:id/content` (range-supported stream/download), `/api/media/locations` (GPS clusters & filters)
- **Albums & Favorites**: `/api/albums` (CRUD), `/api/albums/:id/items` (add/remove/reorder), `/api/favorites` (GET/POST/DELETE toggle)
- **Sync Engine**: `/api/sync/trigger`, `/api/sync/status`, `/api/sync/jobs`

---

## 5. Media Metadata & Sync Pipeline

1. **Discovery**: Paginate `drive.files.list` (`q: "'<folderId>' in parents and trashed = false"`) with `pageToken`, batching supported image & video MIME types.
2. **Deduplication**: Upsert by `(userId, googleAccountId, driveFileId)` using `$addToSet: { folderIds: linkedFolder._id }` so overlapping folders never create duplicate gallery entries.
3. **Metadata Extraction**:
   - Images: Download original stream to temp file (only for unindexed or modified `md5Checksum`/`modifiedTime`), run `exiftool-vendored` to parse `DateTimeOriginal`, `CreateDate`, `GPSLatitude`, `GPSLongitude`, `Make`, `Model`, `LensModel`, `Orientation`, `ExposureTime`, `FNumber`, `ISO`, `FocalLength`. Generate WebP/JPEG thumbnail (`480px` long edge, auto-rotated via `sharp`).
   - Videos: Extract duration, dimensions, codec, and creation tags via `ffprobe` + frame thumbnail via `ffmpeg` (with Drive `thumbnailLink` fallback).
4. **Incremental Updates**: Persist `changesStartPageToken` via `drive.changes.getStartPageToken` and poll `drive.changes.list` on subsequent syncs with exponential backoff on HTTP `429`/`5xx`.

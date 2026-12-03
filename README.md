# DriveLens — Private Google Drive Photo Management Platform

DriveLens is a private, multi-user, multi-account Google Drive photo and video gallery platform. Users connect one or more Google accounts via OAuth 2.0, link unlimited Google Drive folders, and browse photos and videos in a Google Photos-style timeline while keeping Google Drive as the original cloud storage source of truth.

---

## Key Features

- **Multi-User Isolation**: Independent user profiles with email/password registration, Google Sign-In, password reset, HTTP-only rotating JWT cookies, CSRF protection, and strict per-user data isolation.
- **Multi-Account Google Drive Integration**: Connect multiple Google accounts per user, browse parent/child folders, link multiple folders, rename display labels, toggle sync, and unlink without touching Drive originals.
- **Metadata & Thumbnail Pipeline**:
  - **ExifTool** (`exiftool-vendored`) extracts `DateTimeOriginal`, `CreateDate`, camera/lens settings, and GPS coordinates with strict capture-date priority (falling back to Drive `createdTime` marked as estimated).
  - **Sharp** generates auto-oriented `480px` WebP thumbnails.
  - **FFprobe + FFmpeg** extract video duration, dimensions, creation timestamps, and preview frames.
  - **Reverse Geocoding** via OpenStreetMap Nominatim cached in MongoDB `LocationCache` (sends coordinates only, never files).
- **Views & Search**: Chronological Year → Month → Day Timeline, Sticky Year/Month jump navigation, Recently Added, Videos, Favorites, Folder galleries, Virtual Albums, Interactive **Leaflet + OpenStreetMap** GPS cluster map, and multi-facet search.
- **Full-Screen Media Viewer**: High-resolution zoom/fit/original viewer, HTML5 range-streaming video player, keyboard navigation (`←`/`→`, `+`/`-`, `f`, `i`, `Esc`), EXIF inspector, download, and "Open in Google Drive".
- **Resumable Incremental Sync**: Paginated initial folder traversal + Google Drive **Changes API** incremental scans with checkpoints, bounded concurrency, and exponential backoff.

---

## Prerequisites

- **Node.js** 20+ (tested on Node v26.7.0) and **npm**
- **MongoDB** (MongoDB Atlas URI, or local `mongod`, or `USE_MEMORY_DB=true` for zero-setup local dev)
- **Google Cloud Project** with **Google Drive API** enabled and OAuth 2.0 Web Client credentials

> Native binaries for ExifTool, Sharp, FFprobe, and FFmpeg are bundled via npm (`exiftool-vendored`, `sharp`, `@ffprobe-installer/ffprobe`, `@ffmpeg-installer/ffmpeg`), so no manual PATH setup is required.

---

## Installation & Local Development

1. **Install dependencies**:
   ```bash
   npm install
   npm --prefix client install
   npm --prefix server install
   ```

2. **Configure environment variables**:
   Copy `.env.example` to `.env` (in the project root or `server/.env`) and update:
   ```env
   MONGODB_URI=mongodb+srv://<user>:<pass>@cluster.mongodb.net/drivelens
   # Or for local zero-install dev testing:
   # USE_MEMORY_DB=true

   JWT_ACCESS_SECRET=<random-64-char-hex>
   JWT_REFRESH_SECRET=<different-random-64-char-hex>
   COOKIE_SECRET=<random-secret>
   TOKEN_ENCRYPTION_KEY=<64-hex-char-32-byte-aes-key>

   GOOGLE_CLIENT_ID=<your-client-id>.apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=<your-client-secret>
   GOOGLE_AUTH_REDIRECT_URI=http://localhost:5000/api/auth/google/callback
   GOOGLE_DRIVE_REDIRECT_URI=http://localhost:5000/api/google-accounts/callback
   ```

3. **Google Cloud Console OAuth Setup**:
   - Create an **OAuth 2.0 Client ID (Web application)**.
   - Add Authorized Redirect URIs:
     - `http://localhost:5000/api/auth/google/callback`
     - `http://localhost:5000/api/google-accounts/callback`
   - Enable **Google Drive API**.
   - Under **OAuth consent screen**, add the `.../auth/drive.readonly`, `openid`, `email`, and `profile` scopes, and add your Google accounts as **Test Users** during development.
   - *(Note on `drive.readonly`)*: `drive.file` only accesses files opened/created via Picker and does not support recursive browsing of pre-existing folders or Changes API scanning. Public production deployment with `drive.readonly` requires Google OAuth verification.

4. **Start development servers**:
   ```bash
   npm run dev
   ```
   - Frontend: `http://localhost:5173`
   - Backend API: `http://localhost:5000`

---

## Testing & Verification

```bash
# Typecheck server & client
npm run typecheck

# Run backend integration & metadata test suites (uses mongodb-memory-server)
npm test

# Production build
npm run build
```

---

## Security & Privacy Architecture

- **Token Encryption**: Google OAuth refresh and access tokens are encrypted at rest with **AES-256-GCM** (`TOKEN_ENCRYPTION_KEY`) and are never returned to the React frontend.
- **Cookie & CSRF Hardening**: Short-lived HTTP-only `drivelens_access` JWT (15m) + rotating `drivelens_refresh` JWT (7d) with `SameSite=Lax`, paired with double-submit `X-CSRF-Token` validation and Origin checking on mutating requests.
- **Private Media Delivery**: Thumbnails (`/api/media/:id/thumbnail`) and original streams (`/api/media/:id/content`) authenticate the session and verify `media.userId === req.user.id` before streaming from Drive or local disk cache.
- **Account Disconnect & Deletion**: Disconnecting a Google account revokes the OAuth token via Google's revocation endpoint and purges DriveLens credentials/folder indexes. Deleting a DriveLens account removes all user data and cached thumbnails without deleting any original Google Drive files.

---

## Deployment (Render + Vercel + MongoDB Atlas)

1. **Database**: Provision a **MongoDB Atlas** cluster (M0+); Mongoose indexes are defined on all collections (`users`, `googleAccounts`, `linkedFolders`, `mediaFiles`, `albums`, `albumItems`, `favorites`, `syncJobs`, `locationCache`, `auditLogs`).
2. **Backend (Render)**: Deploy `server/` using [render.yaml](file:///e:/My%20Projects/DriveLens/render.yaml). Set production secrets, `NODE_ENV=production`, `CLIENT_URL`, `SERVER_URL`, and production Google OAuth redirect URIs. Attach a persistent disk if you want thumbnail cache persistence across restarts.
3. **Frontend (Vercel or Render Static Site)**: Deploy `client/` (`npm run build` → `dist/`) with [client/vercel.json](file:///e:/My%20Projects/DriveLens/client/vercel.json). Configure `/api/*` rewrites or point `CLIENT_URL` / API origin appropriately.

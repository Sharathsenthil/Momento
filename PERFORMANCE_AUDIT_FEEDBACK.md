# Momento (DriveLens) — Audit & Feedback on Claude Performance Changes

**Audit scope:** Uncommitted working-tree changes across 13 files documented in [PERFORMANCE_CHANGELOG.md](file:///e:/My%20Projects/DriveLens/PERFORMANCE_CHANGELOG.md), evaluated against Momento's constraints (~4,000 photos, Render 512 MB RAM free tier, ephemeral disk, MongoDB, Windows browsers & iPhone Safari/PWA).

**Overall verdict:** **Solid, accurate, and high-impact.** None of these changes conflict with the Render 512 MB OOM/crash-loop protections (`e896bd9`) or break existing tests. Every change addresses a real bottleneck, with a few minor edge cases noted below that are easy to tighten.

---

## Verification Run During Audit

- `server`: `npm.cmd test` (`vitest run`) — **6 test files passed (15 tests passed)**
- `server`: `npm.cmd run typecheck` (`tsc --noEmit`) — **passed (exit 0)**
- `client`: `npm.cmd run typecheck` (`tsc --noEmit`) — **passed (exit 0)**

---

## File-by-File Review & Feedback

### 1. Equality Match on `isTrashedInDrive: false` + Startup Backfill
- **Files:** `server/src/services/spaceAccess.ts`, `server/src/config/db.ts`, `server/src/routes/albums.ts`, `server/src/routes/profile.ts`, `server/src/workers/syncWorker.ts`
- **Is it correct?** **Yes.** All primary `MediaFile` compound indexes (`server/src/models/MediaFile.ts`) place `isTrashedInDrive: 1` immediately before the sort keys (`captureDate: -1, _id: -1` and `indexedAt: -1, _id: -1`). Switching from `{ $ne: true }` to `isTrashedInDrive: false` allows MongoDB to use the index prefix equality match + ordered scan without a blocking in-memory sort.
- **Does it help?** **Yes — major DB speedup** on timeline/folder/type/cursor queries at 4,000+ items.
- **Notes / minor gaps:**
  - `server/src/config/db.ts` safely backfills `{ isTrashedInDrive: { $exists: false } }` asynchronously at boot. If any legacy document ever had `isTrashedInDrive: null`, `{ $exists: false }` would skip it (low risk because the schema defaults `false` and `syncWorker.ts` writes `Boolean(...)`, though `$in: [null]` could also be covered if needed).
  - One `{ $ne: true }` remains in `server/src/routes/albums.ts:91` inside the album cover `$lookup` sub-pipeline (very minor, runs per album cover lookup rather than full gallery pagination).

### 2. Exempt `GET /media/:id/thumbnail` from `apiRateLimiter`
- **File:** `server/src/middleware/security.ts`
- **Is it correct?** **Yes.** `apiRateLimiter` is mounted on `/api`, so `req.path` is `/media/:id/thumbnail` and matches `^\/media\/[^/]+\/thumbnail$`.
- **Does it help?** **Yes — fixes real blank-tile 429 failures** when scrolling a cold grid fires more than 600 thumbnail requests inside 60 seconds.
- **Notes:** `requireAuth` still protects the thumbnail route. Unauthenticated hits to `/api/media/:id/thumbnail` bypass the limiter and immediately hit JWT verification (which fails fast in memory with `401` without touching MongoDB).

### 3. 30-Second Verified User Cache in `requireAuth`
- **Files:** `server/src/middleware/auth.ts`, `server/src/routes/profile.ts`
- **Is it correct?** **Yes.** JWT signature verification (`verifyAccessToken`) still runs on every request; only the `User.findById` lookup is cached for 30s (`USER_CACHE_MAX = 500`), and `profile.ts` clears the user's cache entry via `clearAuthUserCache()` on `displayName` updates and account deletion.
- **Does it help?** **Yes** — removes one MongoDB round trip per request across heavy thumbnail bursts.

### 4. Memoized Google Drive Client (`getCachedDriveClient`)
- **File:** `server/src/services/driveClient.ts`, `server/src/routes/mediaProxy.ts`
- **Is it correct?** **Mostly yes, with one missing invalidation call site.** Skipping per-thumbnail `GoogleAccount.findOne` + AES token decryption + OAuth2 object creation for 10 minutes is a strong speedup for cold thumbnails.
- **Bug / gap found:**
  - `invalidateDriveClient(accountId, userId)` is exported at `server/src/services/driveClient.ts:135`, **but it is not called anywhere in `server/`** (verified across `server/`). If a user disconnects/deletes or reconnects/re-authenticates a Google account in `server/src/routes/googleAccounts.ts`, the stale Drive client stays cached for up to **10 minutes** (`DRIVE_CLIENT_TTL_MS`). `googleAccounts.ts` should call `invalidateDriveClient` on disconnect and OAuth callback re-link.
  - Also minor: on concurrent first misses for the same account, `GoogleAccount.findOne` can run twice before checking the cache a second time, though `getDriveClientForAccount` itself is only called once.

### 5. Dedicated Thumbnail Concurrency Slot (`runWithThumbSlot`) & Abort Skipping
- **Files:** `server/src/services/mediaConcurrency.ts`, `server/src/routes/mediaProxy.ts`
- **Is it correct?** **Yes.**
  - Semaphore accounting in `runWithThumbSlot` (`MAX_THUMB_SLOTS = 4` in prod) properly balances slot increments, queue handoffs, and `isAborted()` returns.
  - Checking `aborted` via `res.on('close', ...)` when `!res.writableFinished` cancels queued thumbnail work cleanly once a user scrolls past tiles.
- **Render 512 MB RAM compatibility:** **Safe.** `persistPreviewBufferAsWebp` only bypasses `runWithMediaSlot` (`MAX_MEDIA_SLOTS = 1` in prod) for small thumbnails (`maxSize <= 480 && buf.length <= 1_500_000`) while `sharp.cache(false)` and `sharp.concurrency(1)` remain active. Heavy raw-image fallback downloads in `mediaProxy.ts` still run inside `runWithMediaSlot`.
- **Minor limitation:** `aborted` prevents queued thumbnails from starting, but does not pass an `AbortSignal` into `fetchSizedDriveThumbnail` once a Drive fetch is already in flight.

### 6. Cached `getYearMonthCounts` Aggregation
- **File:** `server/src/routes/media.ts`
- **Is it correct?** **Yes.** Caching and in-flight deduplicating `yearMonthAgg` (`NAV_CACHE_TTL_MS = 60_000`, `NAV_CACHE_MAX = 100`) prevents re-running the full collection `$group` on every filter switch or route re-entry. `JSON.stringify(baseFilter)` serializes `ObjectId`s deterministically for both personal and space scopes.
- **Minor trade-off:** As noted in `PERFORMANCE_CHANGELOG.md`, `navCache` is not explicitly cleared when a sync finishes or a folder is unlinked, so Jump To counts can lag by up to 60 seconds.

### 7. Client `ThumbImage` Skeleton + Retry & Service Worker Cache Batching
- **Files:** `client/src/components/gallery/TimelineGallery.tsx`, `client/public/sw.js`
- **Is it correct & helpful?** **Yes — significantly improves perceived smoothness and reliability**, especially during Render cold starts and mobile network blips:
  - Pulsing skeleton + opacity fade-in eliminates abrupt tile pop-in.
  - Bounded backoff retries (`1.5s`, `4s`, `9s`) + `"Tap to retry"` prevent permanent blank tiles on transient errors.
  - Raising `MAX_THUMB_CACHE_ENTRIES` (`400 -> 2500`) and trimming only every `50` puts avoids O(n) `cache.keys()` overhead on every thumbnail cache write.
- **Minor bugs / improvements spotted:**
  1. **SW cache key mismatch on `?r=${attempt}` retries:** In `client/public/sw.js`, `cache.match(req)` matches the full URL including query parameters. When a retry succeeds on `/api/media/:id/thumbnail?r=1`, it caches under `?r=1`, so on the next session when `ThumbImage` loads `/api/media/:id/thumbnail` (`attempt === 0`, no `?r=`), the Service Worker misses the cache and hits the server again. Fix: either key the SW cache by `url.pathname` (canonical thumbnail URL without `?r=`) and skip cache read when `url.searchParams.has('r')`, or store `res.clone()` under `url.pathname`.
  2. **`ThumbImage` relies on parent `key={item.id}`:** `TimelineGallery.tsx:484` currently passes `key={item.id}` on `GalleryMediaTile`, so `ThumbImage` unmounts/remounts per item and clears retry timers safely. Still, adding a `useEffect` reset on `[mediaId]` inside `ThumbImage` makes it safe against future reuse if a parent ever drops/changes keys.

---

## Suggested Next Polish Items (Optional)

1. Wire `invalidateDriveClient(account._id, req.user!.id)` into `server/src/routes/googleAccounts.ts` when an account is disconnected/deleted or refreshed via OAuth callback.
2. In `client/public/sw.js`, normalize thumbnail cache keys to `url.pathname` (bypassing `cache.match` when `url.searchParams.has('r')`, and writing succeeded responses under `url.pathname`) so retried thumbnails hit the SW cache on future visits.
3. Add a `useEffect` in `ThumbImage` (`TimelineGallery.tsx`) resetting `attempt`, `loaded`, `failed`, and pending timers whenever `mediaId` changes.

# Momento (DriveLens) — Performance Changelog

Running log of every performance change: **what** changed, **why**, and **how it was verified**.
Updated after each change set. Newest entries at the bottom.

Context: ~4,000 photos, Render free tier (512 MB, ephemeral disk), MongoDB, Windows browsers + iPhone Safari/PWA.
Thumbnail-first / HD-on-demand strategy is intentionally unchanged. Grid virtualization (`@tanstack/react-virtual`) and keyset pagination already existed from commit `ce1b9ca`.

---

## Audit findings (before any change)

| # | Finding | Evidence |
|---|---------|----------|
| 1 | `isTrashedInDrive: { $ne: true }` in every scope filter defeats the compound sort indexes → **blocking in-memory sort over all index keys on every page fetch** | `explain()` on 4,000 docs: `$ne:true` → blocking SORT, 4000 keys examined; `=false` → no SORT, 61 keys examined |
| 2 | Global `apiRateLimiter` (600/min) also counted every thumbnail request. A first-time scroll over thousands of tiles exceeds it → HTTP 429 → tiles stay blank/"loading" forever (`<img>` has no retry) | `server/src/app.ts` mounts limiter on all `/api`; thumbnails are `/api/media/:id/thumbnail` |
| 3 | Every thumbnail request ran `User.findById` (auth) before anything else | `middleware/auth.ts` |
| 4 | Thumbnail cache **miss** path (always hit after a Render restart/deploy, since disk is ephemeral) did per-image: `GoogleAccount.findOne`, token decrypt, new OAuth client, unbounded concurrency, work for tiles already scrolled away | `routes/mediaProxy.ts` |
| 5 | Small thumbnail re-encodes queued behind the single heavy media slot (`MAX_MEDIA_SLOTS=1`), which video transcodes hold for minutes → thumbnails stuck | `services/mediaConcurrency.ts` |
| 6 | Year/month "Jump to" aggregation recomputed on every first-page fetch (each filter change) though it only depends on user/space scope | `routes/media.ts` |

---

## Change set 1 — Server (MongoDB, API, thumbnail pipeline)

### 1. `isTrashedInDrive: false` instead of `{ $ne: true }`
- **Files:** `services/spaceAccess.ts`, `routes/profile.ts`, `workers/syncWorker.ts`, `routes/albums.ts`
- **Why:** Equality on the index prefix lets MongoDB walk `{userId, isTrashedInDrive, captureDate, _id}` in sort order and stop after `limit` keys. `$ne` splits into two ranges and forces a blocking sort (finding #1).
- **Safety:** Sync always writes an explicit boolean. `config/db.ts` now runs a non-blocking `updateMany` backfilling the field on any legacy documents missing it, so they are not hidden.

### 2. Thumbnails exempt from the API rate limiter
- **File:** `middleware/security.ts` (`skip` on `GET /media/:id/thumbnail`)
- **Why:** Finding #2. Still authenticated; all other endpoints keep the 600/min limit.

### 3. 30 s verified-user cache in `requireAuth`
- **Files:** `middleware/auth.ts`, `routes/profile.ts`
- **Why:** Removes one MongoDB round trip from every request, most importantly the thumbnail burst (finding #3). JWT is still verified every request.
- **Trade-off:** A deleted account's still-valid JWT works for ≤30 s. Cache is cleared on account deletion and display-name change.

### 4. Cached Drive client + bounded, abort-aware cold thumbnail generation
- **Files:** `services/driveClient.ts` (`getCachedDriveClient`, 10 min TTL), `services/mediaConcurrency.ts` (`runWithThumbSlot`, 4 slots in prod), `routes/mediaProxy.ts`
- **Why:** Findings #4/#5. No per-image account lookup/decrypt/OAuth construction; at most 4 concurrent Drive fetches (protects 512 MB RAM and Drive quota); if the browser cancelled the request (tile scrolled off-screen) the work is skipped; tiny (≤480 px, ≤1.5 MB) re-encodes no longer wait on the heavy media slot.
- **Also:** freshly generated thumbnails now send `Cache-Control: private, max-age=604800, immutable` (was 1 day), matching the cache-hit path; "unavailable" 404s send `no-store` so they are retried.

### 5. Cached year/month nav aggregation
- **File:** `routes/media.ts` (`getYearMonthCounts`, 60 s TTL, in-flight de-duplicated)
- **Why:** Finding #6. Counts may lag a sync by up to 60 s.

**Verification:** `tsc --noEmit` clean; server test suite 15/15 passing; `explain()` numbers above.

---

## Change set 2 — Client (thumbnail rendering, PWA cache)

### 1. `ThumbImage` tile component with skeleton, fade-in and bounded retry
- **File:** `client/src/components/gallery/TimelineGallery.tsx`
- **Why:** The grid `<img>` had no placeholder and no error handling, so any failed request (429, cold-start 5xx, network blip) left a tile permanently blank, matching the "photos stay in loading state" symptom. Now: pulsing skeleton until `onLoad`, fade-in (no blank flash), up to 3 retries with 1.5 s / 4 s / 9 s backoff (`?r=n` bypasses any cached failure), then a "Tap to retry" button. Timers are cleared on unmount (virtualized tiles unmount constantly).
- Thumbnail-first strategy, `loading="lazy"` and `decoding="async"` unchanged.

### 2. Service-worker thumbnail cache: 400 → 2,500 entries, batched trimming
- **File:** `client/public/sw.js`
- **Why:** 400 entries for a 4,000-photo library meant most thumbnails were re-fetched on every session. On Render's ephemeral disk a re-fetch can mean a cold Drive round trip. ~25 KB/thumbnail ≈ 60 MB at the cap. Trimming called `cache.keys()` (O(n)) after every single put; it now runs every 50 puts.

**Verification:** client `tsc --noEmit` clean.

---

## Not changed (examined, no verified problem)
- **Grid virtualization / cursor pagination / gzip / indexes:** already correct from `ce1b9ca`.
- **Favorites lookup per list request:** one small indexed query; not worth touching many routes.
- **Thumbnail size (480 px WebP q80):** appropriate for ~100–200 px tiles at 2–3× DPR.

## Needs measuring on the deployed app (could not be done locally)
- Real request timings on Render (cold-start wake time, thumbnail miss latency). Suggested: DevTools Network → filter `thumbnail`, hard reload with cache disabled, check for any 429/5xx and time-to-first-tile.
- Whether Atlas shows the `$ne` → `false` improvement as large as locally (indexes are ensured by `createIndexes()` on startup).

## Change set 3 — Fixes from `PERFORMANCE_AUDIT_FEEDBACK.md`

### 1. Invalidate the cached Drive client on disconnect / re-link
- **File:** `server/src/routes/googleAccounts.ts`
- **Why:** `invalidateDriveClient` existed but was never called, so a disconnected or re-authorized account kept its old client for up to 10 minutes. Now called on `DELETE /:id` and in the OAuth callback after the account is upserted.

### 2. Service-worker thumbnail cache keyed by pathname
- **File:** `client/public/sw.js`
- **Why:** A successful retry (`/thumbnail?r=1`) was cached under that URL, so the next session's plain `/thumbnail` request missed the cache and hit the server. Reads and writes now use the canonical `origin + pathname` key. Existing cached entries (stored without a query) remain valid.

### 3. `ThumbImage` resets when `mediaId` changes
- **File:** `client/src/components/gallery/TimelineGallery.tsx`
- **Why:** It relied on the parent's `key={item.id}` to clear retry state. It now clears the timer and resets attempt/loaded/failed itself, so it stays correct if the component is ever reused.

**Verification:** server and client `tsc --noEmit` clean.

### Reviewer notes accepted but not changed
- `{ $ne: true }` left in `albums.ts:91`: it runs on the post-`$lookup` joined document, where the sort index doesn't apply.
- `$exists: false` backfill skips documents with an explicit `null`: sync always writes a boolean, so none are expected.
- In-flight Drive fetches are not cancellable via `AbortSignal`: abort only prevents queued work from starting. Left as is; the 4-slot cap bounds the cost.

---

<!-- Add new change sets below this line -->

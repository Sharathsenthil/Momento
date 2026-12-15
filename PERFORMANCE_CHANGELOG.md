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

## Change set 4 — Memory-limit restarts, viewer lag/loading, video pipeline

**Trigger:** Render reported "Web Service Momento exceeded its memory limit" (automatic restart), plus laggy/slow-loading viewer.

### Memory findings (measured with `process.memoryUsage().rss` on module import)
| Module | RSS cost at boot |
|---|---|
| `googleapis` (full SDK) | **91 MB** |
| mongoose | 34 MB |
| `@googleapis/drive` + `@googleapis/oauth2` + `google-auth-library` | **18 MB** |
| heic-decode / express / sharp / exiftool | 16 / 14 / 11 / 9 MB |

The container limit is 512 MB and includes child processes (ffmpeg, ExifTool/perl), which Node's own RSS does not show. The old `--max-old-space-size=192` heap cap does not bound them.

### 1. Replaced `googleapis` with the slim per-API packages (≈ −73 MB at boot)
- **Files:** `services/googleOAuth.ts`, `services/driveClient.ts`, `routes/auth.ts`, `routes/googleAccounts.ts`, `routes/mediaProxy.ts`, `workers/syncWorker.ts`, `server/package.json`
- **Why:** The full SDK loads every Google API just to use Drive v3 and OAuth2 userinfo. Same API calls, same behavior; tests 15/15 still pass.

### 2. Container memory guard for ffmpeg (new `services/memoryGuard.ts`)
- **Why:** A video conversion (HEVC decode + x264 encode) can add 150–300 MB outside Node's heap. When the container hits 512 MB the kernel kills *everything*, which is the restart Render reported. Now:
  - Heavy work waits (≤30 s) until the container working set (cgroup, excluding reclaimable page cache) is below 330 MB, else fails with "server busy".
  - A watchdog kills **only ffmpeg** if the working set passes 430 MB; the viewer then shows its existing "Retry / Download / Open in Drive" message instead of the whole service restarting.
  - Applied to the video conversion and to video-frame capture during sync.

### 3. Lighter video conversion
- **File:** `services/metadataExtractor.ts`
- Output long edge 1280 → 960 px, CRF 24 → 26, mux queue 1024 → 256. Fewer pixels to encode means faster conversion (shorter "Converting video…" wait) and lower peak memory. Stream-copy of already-H.264/AAC files is unchanged.

### 4. Tighter HEIC in-memory decode limits
- **File:** `services/mediaConcurrency.ts`
- Buffer limit 25 MB → 12 MB, decoded-pixel limit 32 MP → 16 MP. A 32 MP RGBA decode is ~128 MB plus WASM memory. Larger HEICs fall back to Drive's CDN thumbnail path.

### 5. `MALLOC_ARENA_MAX=2` in `render.yaml`
- **Why:** glibc per-thread arenas fragment and inflate RSS under sharp/libvips. Note: Render dashboard env vars override `render.yaml`; add it there too if you manage env in the dashboard.

### 6. HD viewer requests are bounded and abort-aware (lag fix)
- **File:** `routes/mediaProxy.ts` (`/content?mode=view`, `/compat-status`)
- **Why:** Swiping fired requests for the current, previous and next photo; the server kept working on ones the browser had cancelled, and they queued ahead of the photo on screen. HD previews now go through the thumbnail slot (4 concurrent) and skip work for cancelled requests (the old `res.destroyed || req.destroyed` check was unreliable). Also uses the cached Drive client instead of a DB lookup + token decrypt per request.

### 7. Viewer client: removed next-next preload; HD retry
- **Files:** `MediaViewerModal.tsx`, `ViewerCarouselSlide.tsx`
- Removed the `new Image()` preload two slides ahead (cannot be cancelled, so fast swiping stacked stale requests on the server). Adjacent slides still prefetch once the current photo has loaded.
- HD image load failures now retry twice (1.5 s, 4 s) before falling back to the thumbnail. Previously one transient failure left the blurry thumbnail with no recovery.

**Verification:** server and client `tsc --noEmit` clean; server tests 15/15.

### Not verified / to watch after deploy
- I could not reproduce the Render OOM locally, so I cannot say which single allocation caused it. The changes above remove the largest known contributors and add a guard around the largest unbounded one (ffmpeg). After deploy, check Render logs for `[memoryGuard]` lines and `[mem:high]` lines: if they appear often, the instance is too small for video conversion and the next step is disabling in-browser conversion for large videos or upgrading the instance.
- Videos that were never converted still require converting the whole file before playback (no progressive streaming); this wait is shorter now but not eliminated.

---

## Change set 5 — Timeline page replaced by "Memories"

**Why:** The Timeline / "Memory Journey" page was a statistics dashboard (train metaphor, per-year camera/city counts, month-vs-month comparisons), and its endpoint `GET /api/media/timeline-insights` ran about 25 queries per visit, including `$expr` month/day filters that cannot use an index (full scans) and 20 per-year fetches.

### Server (`routes/media.ts`)
- **Removed** `/timeline-insights`. **Added** `GET /api/media/memories`: two small aggregations (images only; reading just date, city and id) cached 5 min per user/space, plus one document query for "On this day" that uses date ranges per year (index-friendly) instead of `$expr`. It returns ids and labels for the cards, with documents only for On This Day.
- **Added** `GET /api/media/memories/items` (loaded only when a story is opened): month/place stories return up to 48 photos; year stories sample up to 4 per month so the story covers the whole year.
- "Trips" are real GPS cities other than the most-photographed (home) city. Nothing is inferred when GPS is missing, and the Trips section is then hidden.
- Tests updated (`galleryAndSync.test.ts`): On This Day, year card, story items, validation (400), and isolation between users. 15/15 passing.

### Client
- New `/memories` route (the old `/timeline` redirects to it) and nav entry "Memories". `TimelinePage.tsx` deleted.
- New components in `client/src/components/memories/`: `MemoriesHeader`, `MemoryFilters`, `OnThisDaySection`, `OnThisDayHero`, `MemoryCard`, `YearsSection`, `TripsSection`, `MonthsSection`, `StoryPlayer`, `MemoryLoadingSkeleton`, `MemoriesEmptyState` (plus a shared `MemoryGridSection`).
- Terracotta accent token (`--terracotta`, light and dark) in `index.css` / `tailwind.config.ts`; system/Inter typography, no new fonts or dependencies.
- Performance: covers use the existing 480 px thumbnails only; reserved aspect ratios; only the On This Day hero image is eager/high priority; collections paginate in the UI (8/6/8 cards, "Show more"); story player mounts only the current slide (thumbnail, then one 1600 px preview) and preloads nothing.
- `ThumbImage` (skeleton, fade-in, retry) extracted to `components/media/ThumbImage.tsx` and shared with the gallery.
- Accessibility/mobile: 44 px tap targets, safe-area insets in the story player, keyboard controls (Esc, arrows, Space), `aria-pressed` filters, reduced motion respected (no autoplay, animations suppressed).
- Existing `MediaViewerModal` is reused for opening photos.

**Verification:** server tests 15/15, server and client `tsc --noEmit` clean, `vite build` OK (Memories chunk 19 kB). **Not done:** I have not viewed the page in a browser (mobile/desktop, light/dark) or with real data, so visual polish and the layouts at 390 px and 1280 px still need your eyes.

---

<!-- Add new change sets below this line -->

## Book modal chunk preload (fix: animations missing after reload)
- After a page reload the lazy `YearlyAlbumBookModal` chunk was fetched and parsed on the first click, so the pop-out and page-turn animations were skipped or janky. Added `components/gallery/preloadBookModal.ts` (single shared import promise); `MemoriesPage` and `AlbumsPage` now start it on mount and their `lazy()` wrappers reuse it.
- **Not verified in a browser** — please reload and click a book to confirm.

## Book data prefetch on hover + remaining page preloads
- New `components/gallery/bookPrefetch.ts`: resting the pointer on (250 ms), focusing or pressing a book on the Memories shelf or Albums bookshelf prefetches its book data (same query keys/staleTime as `YearlyAlbumBookModal`) and the modal chunk, so "Open Book" is usually enabled immediately.
- `AppShell` idle preload now also warms Album Detail, Connected Accounts and Settings.
- **Not verified in a browser.**

## Book animation polish (`YearlyAlbumBookModal.tsx`)
- Pop-out from the shelf uses a spring (slight overshoot + settle); fly-back keeps the timed ease.
- Turning page bends (skewY/scaleX keyframes), front/back faces darken and brighten as the page lifts and lands, and a shadow is cast onto the page being covered. All transform/opacity only (compositor-friendly), no extra DOM beyond three small overlays during a turn.
- **Not verified in a browser.**

## Page turn waits for photos + sakura Love theme scene
- **Fix (3D turn missing after reload):** after a reload the next spread's thumbnails weren't loaded, so the turning leaf showed blank pages and the turn looked skipped. `bookImagePreload.ts` fetches + decodes thumbnails (retained, capped at 80); `goToSpread` now waits for the destination photos (max 2.5 s, "Open Book" shows a spinner meanwhile) before starting the turn. Book data arrival also preloads the first three spreads.
- **Love theme:** `LoveThemeAtmosphere` adds a static SVG sakura tree (about 300 `<use>` blossoms, bottom-left, hidden below `md`) and falling petals (18, half on mobile), animated with transform/opacity only; hearts and orbs unchanged; still disabled under reduced motion.
- **Not verified in a browser.**

## Root cause of "Tap to retry" tiles: expired Google authorization (earlier guesses reverted)
- The real cause was the Google refresh token being rejected (`invalid_grant`; consent screen in Testing mode expires tokens after 7 days), so cold thumbnails could not be fetched from Drive. Reauthorizing fixed it.
- The earlier guesses (removing `priority` from grid tiles, lightening the sakura scene) were reverted: the grid is virtualized so eager loading only affects visible rows, and the sakura scene was not at fault.

## Expired Google account warning banner
- `AppShell` shows an amber banner above every page when any linked Google account is `expired`/`revoked`, with a Reauthorize button to `/accounts`. Reuses the existing `['google-accounts']` query (60 s stale time), so it adds one small request per minute at most.
- **Not verified in a browser.**

## Public /privacy page
- Static, public `PrivacyPage` route (`/privacy`), lazy-free tiny component, no data fetching. Needed as the privacy policy URL so the Google OAuth consent screen can be published (avoids 7-day refresh-token expiry). No performance impact.

## Public /about page
- Tiny static `AboutPage` at `/about` (no data fetching) used as the Google OAuth home page URL, since `/` redirects to login. No performance impact.

## Google Search Console verification file
- Added static `client/public/googlec8c36fbf7b1ec2a7.html` (one line, served from the site root) to prove domain ownership for Google OAuth branding verification. Must stay deployed. No performance impact.

## Static /about and /privacy pages (Google OAuth branding verification)
- Google's checker reads raw HTML and saw the empty SPA shell for `/about` and `/privacy` (content only appeared after JS). Replaced the React `AboutPage`/`PrivacyPage` with plain static HTML in `client/public/about/` and `client/public/privacy/`, served directly by `express.static` (no JS, no API calls). Use the trailing-slash URLs (`/about/`, `/privacy/`). No performance impact.

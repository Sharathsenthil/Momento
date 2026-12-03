# Momento (DriveLens) — Engineering Constraints & Issues Log

> Comprehensive log of architectural constraints, production incidents, performance bottlenecks, media compatibility edge cases, and UX issues encountered and resolved while scaling Momento for **4,000+ Google Drive photos/videos** on **Render Free Tier (512 MB RAM)**, **MongoDB**, **Windows Desktop**, and **iPhone Safari / PWA**.

---

## 1. Infrastructure & Environment Constraints

### 1.1 Render Free Plan — 512 MB RAM & Ephemeral Filesystem
- **Hard 512 MB container memory ceiling:** Exceeding 512 MB total RSS (V8 heap + Node native bindings + `ExifTool` Perl worker + `Sharp`/`libvips` + `heic-decode` WASM + `FFmpeg`/`FFprobe`) triggers an immediate Linux cgroup OOM kill (`SIGKILL`) with no JavaScript error trace in Render logs.
- **CPU oversubscription visibility:** Container `/proc/cpuinfo` can expose many host cores while CPU quota is tightly throttled. Multi-threaded native encoders (`libx264` or `libvips` thread pools) allocate excess frame buffers and spike RSS unless explicitly bounded.
- **Cold starts & ephemeral disk:** Free-tier instances spin down after inactivity, causing multi-second cold wake delays and wiping local temp/cache files (`TEMP_MEDIA_DIR`, `THUMBNAIL_CACHE_DIR`) across restarts or deploys.
- **Dashboard vs `render.yaml` env overrides:** Settings defined in the Render Dashboard (such as `NODE_OPTIONS` or `SYNC_CONCURRENCY`) can override defaults in `render.yaml` and `server/src/config/env.ts` if not kept aligned.

### 1.2 Google Drive API & Proxy Constraints
- **Rate limits & network latency:** Fetching thousands of individual thumbnails or full-resolution originals sequentially through Google Drive `alt=media` saturates server bandwidth and Drive quota.
- **Opaque / expiring thumbnail links:** Drive `thumbnailLink` URLs require size rewriting (e.g., `=s320` for grid cards, `=s1600` for HD viewer previews) and authenticated fallback streaming when CDN links expire or are unavailable.

### 1.3 Target Client Constraints (Windows Laptop & iPhone Safari/PWA)
- **Strict codec support in browsers:** iPhone cameras frequently upload `.HEIC` photos and `HEVC` (`.MOV`) videos with Apple spatial/multichannel audio or non-standard pixel formats. Desktop Chrome/Edge and WebViews often fail to decode HEIC natively or play HEVC videos with audio only (black video).
- **Safari / iOS PWA behavior:** Must handle `100dvh` viewport sizing, touch/drag gestures for details sheets, service worker cache invalidation (`sw.js` `Cache-Control: no-cache`), and avoid memory pressure from decoding thousands of full-res images simultaneously.

---

## 2. Production Incidents & Bugs Faced

### 2.1 Render Repeated Restart Loop Every 3–5 Minutes (`OOM` + `SyncJob` Crash Loop)
- **Commits:** `23c4503`, `e896bd9`
- **Symptoms:**
  - Server booted cleanly (`Connected to MongoDB`, `Momento server listening on port 10000`), then silently restarted every ~2.5–5.3 minutes (`17:58 -> 18:03 -> 18:07 -> 18:10`) with zero Node error logs.
  - First crash aligned with the 5-minute `startBackgroundSyncScheduler()` tick; subsequent crashes happened ~2.5–3.7 minutes after each restart.
- **Root Causes:**
  1. `node --max-old-space-size=320` allowed V8's old-space heap to consume up to 320 MB before triggering urgent GC, leaving <192 MB for Node overhead, `ExifTool` (Perl process), `FFmpeg`, `Sharp`, and `heic-decode` — causing Linux cgroup `SIGKILL` at 512 MB.
  2. `MAX_MEDIA_SLOTS = 2` allowed two heavy native decode/transcode pipelines to run concurrently in memory.
  3. `ExifTool` used default `maxTasksPerProcess` (500), letting Perl child RSS accumulate across batches.
  4. `recoverInterruptedSyncJobs()` in `server/src/workers/syncWorker.ts` immediately re-queued every `status: 'running'` `SyncJob` on every startup with **no retry cap** and **no startup delay**, creating a permanent OOM crash-restart loop whenever a sync job was interrupted mid-run.
- **Resolutions:**
  - Lowered `--max-old-space-size` from `320` to `192` in `server/package.json` and `render.yaml` (and `SYNC_BATCH_SIZE` to `15`).
  - Set `MAX_MEDIA_SLOTS = 1` in production (`server/src/services/mediaConcurrency.ts`) and blocked `heic-decode` in-memory fallback on files `> 25 MB` or `> 32 MP` decoded RGBA.
  - Added `maxTasksPerProcess: 25` to `ExifTool` (`server/src/services/metadataExtractor.ts`) so the Perl worker recycles frequently.
  - Added `recoveryAttempts` on `SyncJob` (`server/src/models/SyncJob.ts`); jobs interrupted `>= 2` times across restarts are marked `failed` instead of looping forever, and recoverable jobs wait `15s` before resuming.
  - Skipped downloading files `> 250 MB` to Render's ephemeral disk during background sync (`MAX_SYNC_DOWNLOAD_BYTES`), switched file upserts/lookups to `.lean()` projections, and added startup/high-RSS (`>= 340 MB`) memory logging, `uncaughtException` / `unhandledRejection` logging, and clean `SIGTERM` shutdown (`server/src/index.ts`).

### 2.2 HEIC Photos Not Loading
- **Commit:** `d7d0d5e`
- **Root Cause:** Prebuilt `sharp` binaries on certain platforms/Linux environments lacked HEVC/HEIC codec support, causing thumbnail generation and preview conversion for `.heic` / `.heif` images to fail.
- **Resolution:** Added a `heic-decode` fallback in `convertImageToWebpFile()` (`server/src/services/mediaConcurrency.ts`) triggered when Sharp throws on `ftyp` HEIF/HEIC headers (`heic`, `heix`, `hevc`, `hevx`, `mif1`, `msf1`, `heif`), plus improved Drive CDN thumbnail fallback.

### 2.3 Videos Playing Audio Only (No Video) or Showing "Cannot Be Played in Browser"
- **Commits:** `b5c3a6c`, `43e5aca`
- **Root Causes:**
  1. iPhone HEVC/H.265 `.MOV` files played audio without video on browsers lacking HEVC decode support.
  2. Synchronous inline video transcoding timed out long HTTP requests or hit Render timeouts.
  3. `FFmpeg` transcoding failed on odd video dimensions (required to be even for `yuv420p` H.264) and multichannel/spatial iPhone audio tracks, and multi-threaded `libx264` risked OOM on 512 MB containers.
- **Resolutions:**
  - Added background browser-compatibility H.264/AAC MP4 transcoding (`transcodeVideoForBrowser()` in `server/src/services/metadataExtractor.ts`) constrained with `-threads 1`, `-preset ultrafast`, even-dimension scaling filter, `-pix_fmt yuv420p`, and `-an` fallback when audio encoding fails.
  - Added non-blocking `/api/media/:id/compat-status` polling (`server/src/routes/mediaProxy.ts`) and player state handling in `ViewerCarouselSlide.tsx` so long transcodes complete cleanly without request timeouts.

### 2.4 Slow HD Photo Loading in Viewer
- **Commit:** `6e201c6`
- **Root Cause:** Viewer waited on full raw Drive file downloads/conversions before showing high-resolution previews, competing with grid thumbnail requests.
- **Resolution:** Added Drive CDN `=s1600` preview fast-path for HD viewer loading (`server/src/routes/mediaProxy.ts`) and prioritized the active viewer item ahead of adjacent prefetch slides (`MediaViewerModal.tsx`, `ViewerCarouselSlide.tsx`).

---

## 3. Scale & Performance Bottlenecks (4,000+ Photos)

- **Commit:** `ce1b9ca`

| Area | Bottleneck Identified | Fix Implemented |
| :--- | :--- | :--- |
| **MongoDB Queries & Indexes** | Missing compound query indexes and `O(N)` `skip()` offset pagination degraded timeline scrolling on deep pages. | Added compound indexes (`server/src/models/MediaFile.ts`) and non-blocking `createIndexes()` in `server/src/config/db.ts`. Replaced `skip()` with `O(1)` keyset cursor pagination (`captureDate \| _id` / `indexedAt \| _id`) in `server/src/routes/media.ts`. |
| **API Payload & Redundant Work** | Uncompressed JSON responses; repeated `countDocuments` & `yearMonthAgg` on every paginated scroll fetch; uncached Drive folder/profile queries. | Enabled Express `compression` excluding binary media streams (`server/src/app.ts`); restricted `totalCount` and `timelineNav` aggregation to first-page fetches (`isFirstFetch`); optimized `profile.ts` / `mediaProxy.ts`. |
| **React Rendering & Memory** | Large photo grids re-rendered excessively on state updates or filter changes; unbounded DOM/image decode work slowed scrolling on modest laptops & iPhone PWA. | Refactored `TimelineGallery.tsx` & `GalleryPage.tsx` with cursor-based infinite queries (`keepPreviousData`), memoized month/row sections and cards, and preserved thumbnail-first + HD-on-demand decoding. |
| **Render Cold Starts & Navigation** | Cold-start `/api/health` wake latency and route switches refetched data and flashed full-page spinners. | Added resilient cold-start handling in `client/src/lib/api.ts`, route-level query caching (`staleTime`, `keepPreviousData`), and background sync / auth improvements (`App.tsx`, `useAuth.ts`). |
| **PWA & Static Asset Caching** | Repeated asset & thumbnail downloads across sessions on desktop and iPhone Safari PWA. | Added `client/public/sw.js` service worker caching strategy (`main.tsx` registration) paired with immutable asset headers and `no-cache` for `index.html` and `sw.js`. |

---

## 4. UX & Navigation Bugs Resolved

- **Jump To Timeline Scroll vs. Filtering (`8fe11c3`):** Clicking a month in the right-side Jump To rail previously mutated active filters and hid other photos. Updated `TimelineGallery.tsx`, `GalleryPage.tsx`, and compacted `SearchFilterBar.tsx` so Jump To smoothly scrolls/positions All Photos to that month without narrowing filters.
- **Memory Timeline Redesign (`ffaa1c3`):** Replaced photo-count comparison charts ("this year vs last year") with a visual Memory Journey album experience (`TimelinePage.tsx`, `server/src/routes/media.ts`).
- **Desktop Side-by-Side Viewer Browsing (`6a4ac26`):** Fixed desktop/laptop viewer lock-in so users can scroll/navigate across photos while the right-side details panel stays open (`MediaViewerModal.tsx`, `ViewerDetailsSheet.tsx`, `useViewerGestures.ts`), keeping bottom-sheet drag-up behavior for small screens.
- **Full-Page Loading Flickers (`71a78a1`):** Eliminated jarring full-page loading resets when switching timeline names, routes, albums, locations, or opening `DriveFolderPickerModal.tsx`.
- **Hero Open Animation Glitch (`f896bd9`):** Prevented neighboring images from flashing briefly during the viewer hero open transition.
- **Auto-Synced Subfolder Albums (`e77b93d`, `7a31fee`):** Added automatic syncing of first-level Drive subfolders into virtual albums, including live updates during sync and handling folder renames/moves/unlinks cleanly.

---

## 5. Summary of Key Commits

| Commit | Focus |
| :--- | :--- |
| `e896bd9` | Render 512 MB OOM stability (`--max-old-space-size=192`, `MAX_MEDIA_SLOTS=1`, ExifTool recycling, sync recovery cap + 15s backoff, memory telemetry) |
| `ce1b9ca` | Full-stack optimization for 4,000+ photos (keyset cursor pagination, MongoDB compound indexes, gzip compression, React memoization, PWA `sw.js`, cold-start handling) |
| `43e5aca` | Fix video compat timeouts, odd dimensions, and spatial audio FFmpeg failures |
| `71a78a1` | Eliminate full-page loading flickers and stale route/picker state |
| `6a4ac26` | Desktop viewer photo browsing with open right-side details panel |
| `ffaa1c3` | Visual Memory Journey `/timeline` redesign |
| `8fe11c3` | Jump To direct scrolling in All Photos & compact `SearchFilterBar` |
| `b5c3a6c` | Automatic browser-compatible H.264/AAC transcoding for HEVC/MOV videos |
| `d7d0d5e` | `heic-decode` fallback for HEIC images & improved Drive thumbnail fallback |
| `6e201c6` | Fast HD photo loading via Drive CDN `=s1600` & active slide prioritization |
| `23c4503` | First-pass streaming media proxy & bounded Sharp/ExifTool/FFmpeg memory |
| `7a31fee` / `e77b93d` | Memory Timeline & auto-synced first-level Drive subfolder albums |

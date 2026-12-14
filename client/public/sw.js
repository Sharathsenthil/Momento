const SHELL_CACHE = 'momento-shell-v1';
const ASSET_CACHE = 'momento-assets-v1';
const THUMB_CACHE = 'momento-thumbs-v1';
// ~25 KB per WebP thumbnail: 2,500 entries is roughly 60 MB, enough to hold a 4,000-photo library's
// recently browsed range without exceeding iOS Safari PWA storage comfort.
const MAX_THUMB_CACHE_ENTRIES = 2500;
const TRIM_EVERY_N_PUTS = 50;
let putsSinceTrim = 0;

const SHELL_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.png',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS).catch(() => undefined))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  const validCaches = new Set([SHELL_CACHE, ASSET_CACHE, THUMB_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => !validCaches.has(k)).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'CLEAR_USER_CACHE') {
    event.waitUntil(caches.delete(THUMB_CACHE));
  }
});

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length > maxEntries) {
    const excess = keys.length - maxEntries;
    await Promise.all(keys.slice(0, excess).map((req) => cache.delete(req)));
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept video/HD content (preserves Safari 206 byte-range streaming) or non-thumbnail APIs
  if (url.pathname.startsWith('/api/')) {
    if (/^\/api\/media\/[^/]+\/thumbnail$/.test(url.pathname)) {
      // Canonical key = pathname only, so a retry (?r=n) is stored and later found under the same
      // key as the normal /thumbnail request instead of missing the cache on the next session.
      const cacheKey = new Request(url.origin + url.pathname);
      event.respondWith(
        caches.open(THUMB_CACHE).then(async (cache) => {
          const cached = await cache.match(cacheKey);
          if (cached) {
            const ct = (cached.headers.get('content-type') || '').toLowerCase();
            if (!ct.startsWith('text/') && !ct.includes('json')) {
              return cached;
            }
            void cache.delete(cacheKey).catch(() => undefined);
          }
          const res = await fetch(req);
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (res.ok && res.status === 200 && !ct.startsWith('text/') && !ct.includes('json')) {
            void cache
              .put(cacheKey, res.clone())
              .then(() => {
                // cache.keys() is O(n); trim in batches instead of after every single put
                putsSinceTrim += 1;
                if (putsSinceTrim >= TRIM_EVERY_N_PUTS) {
                  putsSinceTrim = 0;
                  return trimCache(THUMB_CACHE, MAX_THUMB_CACHE_ENTRIES);
                }
              })
              .catch(() => undefined);
          }
          return res;
        }),
      );
    }
    return;
  }

  // Immutable hashed Vite build assets -> Cache-First
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(ASSET_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const res = await fetch(req);
        if (res.ok && res.status === 200) {
          void cache.put(req, res.clone()).catch(() => undefined);
        }
        return res;
      }),
    );
    return;
  }

  // SPA navigation -> Network-First with offline app-shell fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            void caches
              .open(SHELL_CACHE)
              .then((c) => c.put('/index.html', copy))
              .catch(() => undefined);
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match('/index.html');
          return cached || Response.error();
        }),
    );
  }
});

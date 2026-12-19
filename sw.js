/* Workout Player service worker. Template: 60b9bcf2a4 is replaced by scripts/build_offline.py. */
const VERSION = '60b9bcf2a4';
const CACHE = 'workout-player-' + VERSION;
const FONT_CACHE = 'workout-player-fonts-v1'; // kept across app versions on purpose
const KEEP = new Set([CACHE, FONT_CACHE]);
const BASE = new URL('./', self.location.href).href; // sw.js's folder, works on a sub-path
const BASE_PATH = new URL(BASE).pathname;
const NETWORK_TIMEOUT_MS = 3000;

const PRECACHE = [
  './',
  './index.html',
  './nutrition.html',
  './plan.json',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png',
];
const FONT_HOSTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com']);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(PRECACHE.map(async (path) => {
      const url = new URL(path, BASE).href;
      // Bypass the HTTP cache so the precache is the current deployed copy.
      const resp = await fetch(new Request(url, { cache: 'reload' }));
      if (!resp.ok) throw new Error('precache failed: ' + path + ' HTTP ' + resp.status);
      await cache.put(url, resp);
    }));
  })());
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => !KEEP.has(n)).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    const path = url.pathname;
    const isNavigation = request.mode === 'navigate';
    const isIndex = isNavigation || path === BASE_PATH || path === BASE_PATH + 'index.html';
    const isPlan = path === BASE_PATH + 'plan.json';
    if (path === BASE_PATH + 'nutrition.html') {
      event.respondWith(networkFirst(request, BASE + 'nutrition.html'));
    } else if (isIndex) {
      event.respondWith(networkFirst(request, BASE + 'index.html'));
    } else if (isPlan) {
      event.respondWith(networkFirst(request, BASE + 'plan.json'));
    } else {
      event.respondWith(cacheFirst(request, CACHE));
    }
    return;
  }

  if (FONT_HOSTS.has(url.hostname)) {
    event.respondWith(cacheFirst(request, FONT_CACHE));
  }
});

// Network first with a timeout; falls back to the cached copy. Successful
// network responses always refresh the cache, even if they arrive after the
// timeout. Non-OK responses are never cached.
async function networkFirst(request, key) {
  const cache = await caches.open(CACHE);
  const network = fetch(request).then(async (resp) => {
    if (resp.ok) await cache.put(key, resp.clone());
    return resp;
  });
  network.catch(() => {}); // avoid an unhandled rejection if we fell back to cache

  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('network timeout')), NETWORK_TIMEOUT_MS);
  });
  try {
    const resp = await Promise.race([network, timeout]);
    clearTimeout(timer);
    if (resp.ok) return resp;
  } catch (err) {
    clearTimeout(timer);
  }

  const cached = await cache.match(key);
  if (cached) return cached;
  // Nothing cached: wait for the network however long it takes.
  return network;
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const resp = await fetch(request);
  // Opaque (no-cors) responses from font hosts have ok === false but are fine to keep.
  if (resp.ok || (cacheName === FONT_CACHE && resp.type === 'opaque')) {
    await cache.put(request, resp.clone());
  }
  return resp;
}

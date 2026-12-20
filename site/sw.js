// Placeholders are filled in by scripts/build.mjs.
const VERSION = '__VERSION__';
const SCOPE = new URL(self.registration.scope).pathname;
// Every github.io project shares one origin, so only ever touch caches carrying our own prefix.
const PREFIX = `91kitchen:${SCOPE}:`;
const CACHE = PREFIX + VERSION;
const PRECACHE = __PRECACHE__;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(PRECACHE.map(u => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith(SCOPE)) return;
  // Production's scope also contains the dev preview. Leave that to its own worker.
  if (url.pathname.startsWith(SCOPE + 'dev/') || url.pathname.endsWith('/version.json')) return;
  e.respondWith(/\.(webp|png|woff2)$/.test(url.pathname) ? cacheFirst(e.request) : networkFirst(e.request));
});

async function cacheFirst(req) {
  return (await caches.match(req, { cacheName: CACHE })) || fetch(req);
}

// Fresh when online, so HTML, CSS and JS always belong to the same release; cached when offline or slow.
async function networkFirst(req) {
  const cached = await caches.match(req, { cacheName: CACHE, ignoreSearch: true });
  const network = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' });
  if (!cached) return network;
  const slow = new Promise(resolve => setTimeout(resolve, 3000, cached));
  return Promise.race([network.catch(() => cached), slow]);
}

// Offline support. Network first, so a new version on GitHub Pages shows up
// on the next load; the cache is only used when offline. GitHub API calls
// (sync) are never cached.

const CACHE = 'repaso-v10';
const SHELL = [
  './',
  'index.html',
  'style.css',
  'tour.css',
  'manifest.webmanifest',
  'vendor/ts-fsrs.umd.js',
  'js/app.js',
  'js/db.js',
  'js/store.js',
  'js/scheduler.js',
  'js/swipe.js',
  'js/importer.js',
  'js/sync.js',
  'js/tour.js',
  'js/tour-steps.js',
  'decks/spanish-top-500.json',
  'decks/index.json',
  'icons/icon.svg',
  'icons/icon-192.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })),
  );
});

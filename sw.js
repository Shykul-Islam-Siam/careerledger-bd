'use strict';
// Service worker: lets CareerLedger install as an app and open without a connection.
//
// Strategy: network first, cache as fallback. Online, every request goes to the
// network as before (so a deploy shows up straight away) and the response is kept
// in the cache; offline, the cached copy is served. Only the app's own files and
// the pinned Supabase script are handled. Supabase API calls and the GitHub API
// are never cached, so no personal data ends up in this cache.
//
// When you add a file under assets/, add it to SHELL so the first offline open works,
// and bump CACHE_VERSION when you remove one.

const CACHE_VERSION = 'v1';
const CACHE = `careerledger-${CACHE_VERSION}`;
const SUPABASE_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.js';
const SHELL = [
  './', 'manifest.webmanifest', 'data/jobs.json',
  'assets/fonts/noto-sans-bengali.woff2',
  'assets/img/favicon.svg', 'assets/img/icon-192.png', 'assets/img/icon-512.png', 'assets/img/icon-maskable-512.png', 'assets/img/apple-touch-icon.png',
  'assets/css/tokens.css', 'assets/css/base.css', 'assets/css/auth.css', 'assets/css/layout.css', 'assets/css/components.css',
  'assets/css/responsive.css', 'assets/css/pages.css', 'assets/css/preferences.css', 'assets/css/polish.css',
  'assets/js/config.js', 'assets/js/i18n/en.js', 'assets/js/i18n/bn.js',
  'assets/js/core/utils.js', 'assets/js/core/i18n.js', 'assets/js/core/theme.js', 'assets/js/core/motion.js', 'assets/js/core/pwa.js', 'assets/js/core/empty-art.js',
  'assets/js/data/workspace.js', 'assets/js/data/auth.js', 'assets/js/data/legacy-import.js',
  'assets/js/features/jobs.js', 'assets/js/features/dashboard.js', 'assets/js/features/applications.js', 'assets/js/features/exams.js', 'assets/js/features/calendar.js',
  'assets/js/features/cv.js', 'assets/js/features/reminders.js', 'assets/js/features/settings.js', 'assets/js/main.js',
  SUPABASE_JS,
];

self.addEventListener('install', event => {
  // One missing file should not stop the rest from being cached.
  event.waitUntil(caches.open(CACHE).then(cache => Promise.all(SHELL.map(url => cache.add(new Request(url, {cache:'reload'})).catch(() => {}))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith('careerledger-') && key !== CACHE).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

// The cache key ignores the query string (jobs.json is fetched with ?v=<time>);
// every page load is the same app shell.
function cacheKey(request) {
  if (request.mode === 'navigate') return new URL('./', self.registration.scope).href;
  const url = new URL(request.url); url.search = ''; url.hash = '';
  return url.href;
}

self.addEventListener('fetch', event => {
  const {request} = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const ours = url.origin === self.location.origin || request.url === SUPABASE_JS;
  if (!ours) return;
  const key = cacheKey(request);
  event.respondWith(fetch(request).then(response => {
    if (response.ok && response.type !== 'opaque') {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE).then(cache => cache.put(key, copy)));
    }
    return response;
  }).catch(async () => {
    const cached = await caches.match(key);
    if (cached) return cached;
    throw new Error('Offline and not cached');
  }));
});

/* FluTrack service worker (classic). Conservative by design for a data site:
   pages and data are network-FIRST (freshness wins; cache is only the offline
   fallback), while static assets are stale-while-revalidate. Cross-origin
   requests (e.g. the CDC API), same-origin /api/ endpoints, and any
   query-bearing URL (including accidental ?zip= navigations) are never
   intercepted or cached. Responses that are non-200 errors or carry
   `Cache-Control: private` or `no-store` are never written to Cache Storage.
   On `activate`, any older `flutrack-<build>` Cache Storage bucket is deleted
   on active returning browsers before claiming clients. */

var VERSION = '__BUILD__';
var CACHE = 'flutrack-' + VERSION;
var OFFLINE_URL = '/offline.html';
var PRECACHE = ['/', OFFLINE_URL, '/manifest.webmanifest'];

function canCacheResponse(res) {
  if (!res || res.status !== 200) return false;
  if (res.type && res.type !== 'basic' && res.type !== 'default') return false;
  var cc = (res.headers && res.headers.get && res.headers.get('cache-control')) || '';
  if (/\b(?:private|no-store)\b/i.test(cc)) return false;
  return true;
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(PRECACHE).catch(function () {});
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys.map(function (k) {
            if (k !== CACHE) return caches.delete(k);
          })
        );
      })
      .then(function () {
        return self.clients.claim();
      })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // never touch cross-origin
  if (url.pathname.indexOf('/api/') === 0) return; // lookups follow their own HTTP cache headers
  if (url.search) return; // never intercept or persist query-bearing URLs (e.g. accidental ?zip=)

  var isDoc = req.mode === 'navigate' || (req.headers.get('accept') || '').indexOf('text/html') !== -1;
  var isData = url.pathname.indexOf('/data/') === 0;

  if (isDoc || isData) {
    // Network-first: try the network, cache only public 200 responses, fall back to cache, then offline page.
    event.respondWith(
      fetch(req)
        .then(function (res) {
          if (canCacheResponse(res)) {
            var copy = res.clone();
            caches.open(CACHE).then(function (c) {
              c.put(req, copy);
            });
          }
          return res;
        })
        .catch(function () {
          return caches.match(req).then(function (hit) {
            return hit || (isDoc ? caches.match(OFFLINE_URL) : Response.error());
          });
        })
    );
    return;
  }

  // Static assets: stale-while-revalidate (caching only public 200 responses).
  event.respondWith(
    caches.match(req).then(function (hit) {
      var fetched = fetch(req)
        .then(function (res) {
          if (canCacheResponse(res)) {
            var copy = res.clone();
            caches.open(CACHE).then(function (c) {
              c.put(req, copy);
            });
          }
          return res;
        })
        .catch(function () {
          return hit;
        });
      return hit || fetched;
    })
  );
});

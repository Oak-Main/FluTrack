import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// The service worker must never intercept or store same-origin /api/ responses:
// Cache Storage ignores Cache-Control, so a cached /api/area response would keep
// a looked-up ZIP on the device, overriding `Cache-Control: private, no-store`.
// On `activate`, prior `flutrack-<oldBuild>` Cache Storage buckets (including any
// pre-fix `/api/area` entries) must be evicted on active returning browsers.
function loadWorker(version = 'newbuild', initialBuckets = {}, fetchImpl) {
  const handlers = {};
  const buckets = new Map(
    Object.entries(initialBuckets).map(([name, urls]) => [name, new Set(urls)])
  );
  const puts = [];
  let skipWaitingCalled = false;
  let claimed = false;
  const self = {
    location: { origin: 'https://flufollower.com' },
    addEventListener: (type, fn) => (handlers[type] = fn),
    skipWaiting() {
      skipWaitingCalled = true;
    },
    clients: {
      claim() {
        claimed = true;
      },
    },
  };
  const caches = {
    open: async (name) => {
      if (!buckets.has(name)) buckets.set(name, new Set());
      const bucket = buckets.get(name);
      return {
        put: async (req) => {
          const url = typeof req === 'string' ? req : req.url;
          bucket.add(url);
          puts.push(url);
        },
        addAll: async (urls) => {
          for (const u of urls) bucket.add(new URL(u, 'https://flufollower.com').href);
        },
      };
    },
    match: async () => undefined,
    keys: async () => [...buckets.keys()],
    delete: async (name) => buckets.delete(name),
  };
  const fetch =
    fetchImpl ||
    (async () =>
      new Response('{}', {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' },
      }));
  const src = readFileSync(new URL('../src/scripts/sw.js', import.meta.url), 'utf8').replace('__BUILD__', version);
  runInNewContext(src, { self, caches, fetch, URL, Response, Promise, console });
  return { handlers, puts, buckets, state: () => ({ skipWaitingCalled, claimed }) };
}

function dispatch(handlers, url, accept = 'application/json') {
  let responded = false;
  let promise = null;
  handlers.fetch({
    request: new Request(url, { headers: { Accept: accept } }),
    respondWith(p) {
      responded = true;
      promise = p;
      return p;
    },
  });
  return { responded, promise };
}

test('service worker never intercepts or caches /api/area (explicit ZIP, blank, HTML) or /api/report', async () => {
  const { handlers, puts } = loadWorker();
  for (const [url, accept] of [
    ['https://flufollower.com/api/area?zip=94612', 'application/json'],
    ['https://flufollower.com/api/area', 'application/json'],
    ['https://flufollower.com/api/area?zip=', 'text/html'],
    ['https://flufollower.com/api/official?state=CA', 'application/json'],
  ]) {
    assert.equal(dispatch(handlers, url, accept).responded, false, `${url} must pass straight to the network`);
  }
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(puts.filter((u) => u.includes('/api/')), []);
  // Clean query-free public pages and data keep their existing offline behaviour.
  const homeHit = dispatch(handlers, 'https://flufollower.com/', 'text/html');
  const dataHit = dispatch(handlers, 'https://flufollower.com/data/snapshot.json');
  assert.equal(homeHit.responded, true);
  assert.equal(dataHit.responded, true);
  await Promise.all([homeHit.promise, dataHit.promise]);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(puts, ['https://flufollower.com/', 'https://flufollower.com/data/snapshot.json']);
});

test('synthetic regression: service worker bypasses query-bearing navigations/assets (incl. accidental ?zip=) and refuses to cache private, no-store, or error responses', async () => {
  const responsesByPath = {
    '/404.html': new Response('not found', {
      status: 200,
      headers: { 'Content-Type': 'text/html', 'Cache-Control': 'private, no-store' },
    }),
    '/private-doc/': new Response('private', {
      status: 200,
      headers: { 'Content-Type': 'text/html', 'Cache-Control': 'private, max-age=300' },
    }),
    '/nostore-asset.js': new Response('// no-store', {
      status: 200,
      headers: { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' },
    }),
    '/mistyped-lookup': new Response('404 page', {
      status: 404,
      headers: { 'Content-Type': 'text/html', 'Cache-Control': 'public, max-age=0' },
    }),
    '/assets/broken.js': new Response('error', {
      status: 500,
      headers: { 'Content-Type': 'text/javascript', 'Cache-Control': 'public, max-age=300' },
    }),
    '/states/': new Response('<html>states</html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html', 'Cache-Control': 'public, max-age=0, must-revalidate, s-maxage=300' },
    }),
  };

  const { handlers, puts } = loadWorker('20261229r3', {}, async (req) => {
    const u = new URL(typeof req === 'string' ? req : req.url);
    return (
      responsesByPath[u.pathname] ||
      new Response('ok', { status: 200, headers: { 'Cache-Control': 'public, max-age=300' } })
    );
  });

  // 1. Any query-bearing URL (including accidental ?zip= on navigations, data, or assets) is never intercepted
  for (const [queryUrl, accept] of [
    ['https://flufollower.com/?zip=94612', 'text/html'],
    ['https://flufollower.com/state/california/?zip=94612', 'text/html'],
    ['https://flufollower.com/mistyped?zip=94612', 'text/html'],
    ['https://flufollower.com/data/snapshot.json?zip=94612', 'application/json'],
    ['https://flufollower.com/assets/styles.css?zip=94612', 'text/css'],
  ]) {
    assert.equal(dispatch(handlers, queryUrl, accept).responded, false, `${queryUrl} must bypass SW`);
  }

  // 2. Intercepted query-free requests whose responses are private, no-store, 404, or 500 are NEVER stored in Cache Storage
  const pending = [];
  for (const [path, accept] of [
    ['https://flufollower.com/404.html', 'text/html'],
    ['https://flufollower.com/private-doc/', 'text/html'],
    ['https://flufollower.com/nostore-asset.js', 'text/javascript'],
    ['https://flufollower.com/mistyped-lookup', 'text/html'],
    ['https://flufollower.com/assets/broken.js', 'text/javascript'],
    ['https://flufollower.com/states/', 'text/html'],
  ]) {
    const d = dispatch(handlers, path, accept);
    assert.equal(d.responded, true, `${path} handled network-first/SWR`);
    pending.push(d.promise);
  }
  await Promise.all(pending);
  await new Promise((r) => setTimeout(r, 15));

  // Only the public 200 /states/ document was cached; every private, no-store, 404, 500, and ?zip= URL was excluded
  assert.deepEqual(puts, ['https://flufollower.com/states/']);
});

test('service worker activation evicts prior flutrack-<old> caches containing pre-fix /api/area entries', async () => {
  const { handlers, buckets, state } = loadWorker('20261229build', {
    'flutrack-legacy20261227': [
      'https://flufollower.com/',
      'https://flufollower.com/api/area?zip=94612',
      'https://flufollower.com/api/area',
    ],
  });

  let installWork;
  handlers.install({ waitUntil: (p) => (installWork = p) });
  await installWork;

  let activateWork;
  handlers.activate({ waitUntil: (p) => (activateWork = p) });
  await activateWork;

  assert.equal(state().skipWaitingCalled, true);
  assert.equal(state().claimed, true);
  assert.equal(buckets.has('flutrack-legacy20261227'), false, 'prior SW cache bucket evicted on activate');
  assert.deepEqual([...buckets.keys()], ['flutrack-20261229build']);
  const currentEntries = [...buckets.get('flutrack-20261229build')];
  assert.equal(
    currentEntries.some((u) => u.includes('/api/')),
    false,
    'active cache holds zero /api/ entries'
  );
});

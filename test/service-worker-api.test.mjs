import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// The service worker must never intercept or store same-origin /api/ responses:
// Cache Storage ignores Cache-Control, so a cached /api/area response would keep
// a looked-up ZIP on the device, overriding `Cache-Control: private, no-store`.
// On `activate`, prior `flutrack-<oldBuild>` Cache Storage buckets (including any
// pre-fix `/api/area` entries) must be evicted on active returning browsers.
function loadWorker(version = 'newbuild', initialBuckets = {}) {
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
  const fetch = async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } });
  const src = readFileSync(new URL('../src/scripts/sw.js', import.meta.url), 'utf8').replace('__BUILD__', version);
  runInNewContext(src, { self, caches, fetch, URL, Response, Promise, console });
  return { handlers, puts, buckets, state: () => ({ skipWaitingCalled, claimed }) };
}

function dispatch(handlers, url, accept = 'application/json') {
  let responded = false;
  handlers.fetch({
    request: new Request(url, { headers: { Accept: accept } }),
    respondWith(p) {
      responded = true;
      return p;
    },
  });
  return responded;
}

test('service worker never intercepts or caches /api/area (explicit ZIP, blank, HTML) or /api/report', async () => {
  const { handlers, puts } = loadWorker();
  for (const [url, accept] of [
    ['https://flufollower.com/api/area?zip=94612', 'application/json'],
    ['https://flufollower.com/api/area', 'application/json'],
    ['https://flufollower.com/api/area?zip=', 'text/html'],
    ['https://flufollower.com/api/official?state=CA', 'application/json'],
  ]) {
    assert.equal(dispatch(handlers, url, accept), false, `${url} must pass straight to the network`);
  }
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(puts.filter((u) => u.includes('/api/')), []);
  // Static pages and data keep their existing offline behaviour.
  assert.equal(dispatch(handlers, 'https://flufollower.com/', 'text/html'), true);
  assert.equal(dispatch(handlers, 'https://flufollower.com/data/snapshot.json'), true);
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

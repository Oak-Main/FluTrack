import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// The service worker must never intercept or store same-origin /api/ responses:
// Cache Storage ignores Cache-Control, so a cached /api/area response would keep
// a looked-up ZIP or an IP-derived approximate location on the device.
function loadWorker() {
  const handlers = {};
  const puts = [];
  const self = {
    location: { origin: 'https://flufollower.com' },
    addEventListener: (type, fn) => (handlers[type] = fn),
    skipWaiting() {},
    clients: { claim() {} },
  };
  const caches = {
    open: async () => ({ put: (req) => puts.push(req.url), addAll: async () => {} }),
    match: async () => undefined,
    keys: async () => [],
    delete: async () => true,
  };
  const fetch = async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } });
  const src = readFileSync(new URL('../src/scripts/sw.js', import.meta.url), 'utf8');
  runInNewContext(src, { self, caches, fetch, URL, Response, Promise, console });
  return { handlers, puts };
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

import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/ingest/src/index.js';
import { recordPublication, readPublication, reconcilePublication } from '../workers/ingest/src/publication.js';
import { publicIngest, dailyStamp, hospitalSection } from '../build/lib/daily-ingest.mjs';
import { shouldDeploy } from '../build/rebuild-gate.mjs';
import { states } from '../src/scripts/states-data.js';
import { COUNTY_NAMES } from '../src/server/county-names.js';
import { d1, kv, fixture } from './helpers/cloudflare.mjs';

const hook = 'https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/' + crypto.randomUUID();
const env = () => ({ DB: d1(), OFFICIAL_CACHE: kv(), PAGES_DEPLOY_HOOK: hook });
const info = async (bindings, suffix = '') => (await worker.fetch(new Request('https://example.test/health' + suffix), bindings)).json();
const fixtureWval = fixture('atcp-73re')[0];

test('the scheduled handler publishes one fully stored receipt, then verifies it on the custom domain', async (t) => {
  const bindings = env();
  const event = { cron: '17 20 * * *', scheduledTime: Date.now() };
  const weekEnd = new Date(event.scheduledTime);
  weekEnd.setUTCDate(weekEnd.getUTCDate() - (weekEnd.getUTCDay() + 1) % 7);
  const week = weekEnd.toISOString().slice(0, 10);
  const counties = Object.entries(COUNTY_NAMES).slice(0, 150).map(([fips, name]) => ({
    ...fixtureWval, state_territory: states.find(s => s.fips === fips.slice(0, 2)).abbr,
    counties_served: name, site: fips, week_end: week,
  }));
  const admissions = [...states, { abbr: 'USA' }].map(s => ({ jurisdiction: s.abbr, weekendingdate: week, totalconfflunewadm: '10' }));
  const rows = {
    'vutn-jzwm': states.map(s => ({ geography: s.abbr, week_end: week, pathogen: 'COVID-19', percent_visits: '1' })),
    'f3zz-zga5': states.map(s => ({ geography: s.abbr, week_end: week, label: 'Low' })),
    'atcp-73re': counties, 'vdzy-6i9v': admissions, 'ua7e-t2fy': admissions, 'mpgq-jmmr': admissions,
  };
  let pulls = 0, posts = 0;
  const deployment = crypto.randomUUID();
  const pending = [];
  const ctx = { waitUntil: p => pending.push(p) };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === hook) {
      posts++;
      assert.equal(options.method, 'POST');
      assert.equal(options.redirect, 'manual');
      assert.equal((await info(bindings)).last_confirmed.kv_failed.length, 0);
      return Response.json({ success: true, result: { id: deployment } });
    }
    pulls++;
    const dataset = new URL(url).pathname.split('/').at(-1).split('.')[0];
    return Response.json(rows[dataset]);
  });
  await worker.scheduled(event, bindings, ctx);
  await Promise.all(pending);
  await worker.scheduled(event, bindings, ctx);
  await Promise.all(pending);
  assert.equal(pulls, 6);
  assert.equal(posts, 1);
  const day = new Date(event.scheduledTime).toISOString().slice(0, 10);
  // Simulate another region's KV cache still serving yesterday's receipt.
  bindings.OFFICIAL_CACHE.store.clear();
  const health = await info(bindings, '?day=' + day);
  assert.equal(health.last_confirmed.confirmed, true);
  assert.equal(health.scheduled_run.finished_at, health.last_confirmed.finished_at);
  assert.equal(health.pages_publication.deployment_id, deployment);
  assert.equal(health.pages_publication.verified_at, null);
  const status = publicIngest(health);
  const snapshot = { kind: 'live', weekEnding: week, ingestCheckedAt: status.checkedAt };
  const html = () => `<main data-week="${week}">${dailyStamp(status)}${hospitalSection(status)}</main>`;
  let visible = false;
  const publicRead = async (url, options) => {
    assert.equal(new URL(url).origin, 'https://flufollower.com');
    assert.equal(options.redirect, 'manual');
    if (url.endsWith('/snapshot.json')) return Response.json(snapshot);
    if (url.endsWith('/ingest-status.json')) return Response.json(status);
    return new Response(visible ? html() : '<main>Previous build</main>');
  };
  const then = Date.now() + 10 * 60_000;
  await reconcilePublication(bindings, { now: then, fetchImpl: publicRead });
  assert.equal((await info(bindings)).pages_publication.verified_at, null);
  visible = true;
  status.nationalAdmissions.counts.influenza++;
  await reconcilePublication(bindings, { now: then + 10 * 60_000, fetchImpl: publicRead });
  assert.equal((await info(bindings)).pages_publication.verified_at, null, 'published figures must also match the stored confirmation');
  status.nationalAdmissions.counts.influenza--;
  await reconcilePublication(bindings, { now: then + 20 * 60_000, fetchImpl: publicRead });
  assert.ok((await info(bindings)).pages_publication.verified_at);
  await reconcilePublication(bindings, { now: then + 90 * 60_000, fetchImpl: assert.fail });
  assert.equal((await info(bindings)).pages_publication.attempts, 1);
});

test('manual and incomplete pulls never enqueue, and two consumers claim only one POST', async () => {
  const bindings = env();
  const receipt = { confirmed: true, trigger: 'scheduled', scheduled_for: '2026-11-28T20:17:00Z', finished_at: '2026-11-28T20:18:00Z' };
  await recordPublication(bindings.DB, { ...receipt, trigger: 'manual' });
  await recordPublication(bindings.DB, { ...receipt, confirmed: false });
  await reconcilePublication(bindings, { fetchImpl: assert.fail });
  assert.equal(await readPublication(bindings.DB), null);
  await recordPublication(bindings.DB, receipt);
  let posts = 0;
  const ambiguous = async () => { posts++; throw new Error(hook); };
  const now = Date.parse(receipt.finished_at);
  const results = await Promise.allSettled([1, 2].map(() => reconcilePublication(bindings, { now, fetchImpl: ambiguous })));
  assert.equal(results.filter(r => r.status === 'rejected').length, 1);
  assert.equal(posts, 1);
  assert.doesNotMatch(JSON.stringify(await info(bindings)), /deploy_hooks/);
  const recovered = crypto.randomUUID();
  const retry = async url => {
    if (url !== hook) return new Response('offline', { status: 503 });
    posts++;
    return Response.json({ success: true, result: { id: recovered } });
  };
  await reconcilePublication(bindings, { now: now + 10 * 60_000, fetchImpl: retry });
  assert.equal(posts, 1);
  await reconcilePublication(bindings, { now: now + 50 * 60_000, fetchImpl: retry });
  assert.equal(posts, 2);
  assert.equal((await readPublication(bindings.DB)).publication.deployment_id, recovered);
});

test('a 200 without a Pages deployment ID is an unaccepted request', async () => {
  const bindings = env();
  await recordPublication(bindings.DB, { confirmed: true, trigger: 'scheduled', scheduled_for: '2026-11-28T20:17:00Z' });
  await assert.rejects(reconcilePublication(bindings, { fetchImpl: () => Response.json({ success: false }) }), /no deployment ID/);
  assert.equal((await readPublication(bindings.DB)).publication.deployment_id, null);
});

test('a redirect from Pages is rejected without following its location', async () => {
  const bindings = env();
  await recordPublication(bindings.DB, { confirmed: true, trigger: 'scheduled', scheduled_for: '2026-11-28T20:17:00Z' });
  const seen = [];
  const redirected = async (url, options) => {
    seen.push(url);
    assert.equal(options.redirect, 'manual');
    return Response.redirect('https://example.invalid/other', 307);
  };
  await assert.rejects(reconcilePublication(bindings, { fetchImpl: redirected }), /HTTP 307/);
  assert.deepEqual(seen, [hook]);
  assert.equal((await readPublication(bindings.DB)).publication.deployment_id, null);
});

test('a redirect on any public resource leaves the publication unverified', async () => {
  const now = Date.parse('2026-11-28T20:18:00Z');
  for (const redirected of ['/', '/data/ingest-status.json', '/data/snapshot.json']) {
    const bindings = env();
    await recordPublication(bindings.DB, { confirmed: true, trigger: 'scheduled', scheduled_for: '2026-11-28T20:17:00Z' });
    const id = crypto.randomUUID();
    await reconcilePublication(bindings, { now, fetchImpl: () => Response.json({ success: true, result: { id } }) });
    const reads = [];
    await reconcilePublication(bindings, { now: now + 10 * 60_000, fetchImpl: (url, options) => {
      const { origin, pathname } = new URL(url);
      reads.push({ origin, pathname, mode: options.redirect });
      if (pathname === redirected) return Response.redirect('https://example.invalid/other', 307);
      return pathname === '/' ? new Response('<main></main>') : Response.json({});
    } });
    assert.equal(reads.length, 3);
    assert.ok(reads.every(read => read.origin === 'https://flufollower.com' && read.mode === 'manual'));
    const { publication } = await readPublication(bindings.DB);
    assert.equal(publication.last_error, 'Public verification unavailable');
    assert.equal(publication.verified_at, null);
    assert.equal(publication.deployment_id, id);
    assert.equal(publication.attempts, 1);
  }
});

test('the scheduled GitHub checkpoint defers to the Worker, preserving independently newer primary weeks', () => {
  const built = { kind: 'live', weekEnding: '2026-11-28' };
  const deployed = { kind: 'live', weekEnding: '2026-11-21' };
  assert.equal(shouldDeploy({ built, deployed, workerPublishes: true }).deploy, false);
  assert.equal(shouldDeploy({ built, deployed: null, dailyConfirmed: false, workerPublishes: true }).deploy, false);
  assert.equal(shouldDeploy({ built, deployed, dailyConfirmed: false, workerPublishes: true }).deploy, true);
});

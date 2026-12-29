import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1, kv } from './helpers/cloudflare.mjs';
import { runIngest, writeKvForStates } from '../workers/ingest/src/index.js';
import { runSource, sourceDefs } from '../workers/ingest/src/pull.js';
import { states } from '../src/scripts/states-data.js';
import { buildAreaPayload, refreshState, stateSourceDefs } from '../src/server/area.js';
import { loadOfficialRows, docsFromRows } from '../src/server/official-store.js';
import { onRequestGet } from '../functions/api/official.js';

const first = new Date('2026-12-11T20:17:41.284Z');
const revised = new Date('2026-12-18T20:17:41.284Z');
const later = new Date('2026-12-19T20:17:41.284Z');
const week = '2026-12-05';
const current = '2026-12-12';
const row = (label, week_end = week, geography = 'South Carolina') => ({ label, week_end, geography });
const missing = row('Data Unavailable');
const coverage = states.filter(s => s.abbr !== 'SC').slice(0, 25).map(s => row('Low', current, s.abbr));
const env = () => ({ DB: d1(), OFFICIAL_CACHE: kv() });
const ingest = (bindings, now, rows) => runIngest(bindings, {
  only: ['nssp_ari'], now, fetchImpl: async () => Response.json(rows),
});
async function read(bindings) {
  const response = await onRequestGet({ env: bindings, request: new Request('https://example.test/api/official?state=SC') });
  assert.equal(response.status, 200);
  return (await response.json()).official.state.nssp_ari;
}

test('a CDC withdrawal supersedes the state reading, survives a cache rebuild and never counts as coverage', async () => {
  const b = env();
  await ingest(b, first, [...coverage.map(r => ({ ...r, week_end: week })), row('Moderate')]);
  assert.equal((await read(b)).readings[0].level_label, 'Moderate');
  const result = await ingest(b, revised, [...coverage, row('Low', '2026-11-28'), missing, row('Data Unavailable', current)]);
  assert.equal(result.sources.nssp_ari.ok, true);
  assert.equal(result.sources.nssp_ari.latest_geos, 25);
  assert.equal(result.sources.nssp_ari.geos, 26);
  const entry = await read(b);
  assert.equal(entry.week_ending, current);
  assert.equal(entry.status, 'unavailable');
  assert.deepEqual(entry.readings, []);
  assert.deepEqual(entry.superseded_weeks, [week]);
  assert.deepEqual(entry.series['ari:activity_level'], [{ week_ending: '2026-11-28', value: 1 }]);
  const rows = await loadOfficialRows(b.DB, ['SC'], revised);
  assert.equal(rows.find(x => x.metric === 'activity_level' && x.week_ending === week).level_label, 'Moderate');
  const stateDoc = docsFromRows(rows, revised).get('state:SC');
  assert.deepEqual(stateDoc.sources.nssp_ari, entry);
  const area = buildAreaPayload({ location: { state: 'SC' }, stateDoc, now: revised });
  assert.equal(area.highlights.ari, null);
  assert.equal(area.official.nssp_ari.status, 'unavailable');
  await writeKvForStates(b, ['SC'], later);
  assert.deepEqual(await read(b), entry);
  await ingest(b, later, [...coverage, missing, row('Minimal', current)]);
  const restored = await read(b);
  assert.equal(restored.readings[0].value, 0);
  assert.deepEqual(restored.series['ari:activity_level'].map(r => r.week_ending), ['2026-11-28', current]);
  assert.deepEqual(restored.superseded_weeks, [week]);
});

test('failed, empty, unrecognized, thin and conflicting pulls do not retract a reading', async () => {
  const b = env();
  await ingest(b, first, [...coverage.map(r => ({ ...r, week_end: week })), row('Moderate')]);
  const original = await read(b);
  for (const rows of [[], [missing], [...coverage.slice(1), missing, row('Data Unavailable', current)],
    [...coverage, row('Data Unavailable', '2026-12-26')], [...coverage, row('Unexpected')],
    [...coverage, row(null)], [...coverage, missing, row('Moderate')], [...coverage, row('Moderate'), missing]]) {
    await ingest(b, revised, rows);
    assert.deepEqual(await read(b), original);
  }
  await runIngest(b, { only: ['nssp_ari'], now: revised, fetchImpl: async () => new Response('', { status: 503 }) });
  assert.deepEqual(await read(b), original);
  const def = sourceDefs(revised).find(d => d.key === 'nssp_ari');
  const result = await runSource(def, { now: revised, fetchImpl: async () => Response.json([...coverage, row('Data Unavailable', '2026-12-19')]) });
  assert.equal(result.ok, false);
  assert.deepEqual(result.rows, []);
});

test('a one-state refresh accepts an explicit withdrawal alone, then the same level can be reinstated', async () => {
  const b = env();
  const def = stateSourceDefs('SC', revised).find(d => d.key === 'nssp_ari');
  assert.match(new URL(def.url).searchParams.get('$where'), /week_end >=/);
  const refresh = (now, rows) => refreshState(b, 'SC', {
    now, fetchImpl: async url => url.includes('f3zz-zga5') ? Response.json(rows) : new Response('', { status: 503 }),
  });
  await refresh(first, [row('Moderate')]);
  assert.equal((await read(b)).readings[0].value, 2);
  await refresh(revised, [missing]);
  const withdrawn = await read(b);
  assert.equal(withdrawn.status, 'unavailable');
  assert.deepEqual(withdrawn.readings, []);
  await refresh(later, [row('Moderate')]);
  assert.equal((await read(b)).readings[0].value, 2);
  assert.equal((await read(b)).superseded_weeks, undefined);
  await refresh(revised, [missing]);
  assert.equal((await read(b)).readings[0].value, 2, 'an older response cannot replace a later observation');
  await refresh(new Date('2026-12-21T20:00:00Z'), [row('Moderate')]);
  await refresh(new Date('2026-12-20T20:00:00Z'), [missing]);
  assert.equal((await read(b)).readings[0].value, 2, 'a repeated confirmation also blocks late withdrawals');
});

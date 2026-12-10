import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fetchLiveSignals } from '../src/scripts/data-sources.js';

// The pipeline against real captured upstream responses.
//
// test/fixtures/cdc/vutn-jzwm-2026-11-28.json and
// test/fixtures/cdc/f3zz-zga5-2026-11-28.json are the responses the site read
// from CDC on 2026-12-04, captured verbatim from
//
//   https://data.cdc.gov/resource/vutn-jzwm.json?$select=week_end,geography,pathogen,percent_visits&$where=week_end >= '2026-11-28'&$order=week_end DESC&$limit=5000
//   https://data.cdc.gov/resource/f3zz-zga5.json?$select=week_end,geography,label&$where=week_end >= '2026-11-28'&$order=week_end DESC&$limit=5000
//
// They are recordings, not mocks: the row shapes, the geography names, the
// national row and the territories are exactly what the upstream sent. A
// schema change upstream shows up here as a failed assertion instead of a
// quietly stale site.

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/cdc/${name}`, import.meta.url), 'utf8'));

const ED = fixture('vutn-jzwm-2026-11-28.json');
const ARI = fixture('f3zz-zga5-2026-11-28.json');
const WASTEWATER = fixture('atcp-73re.json');

const CAPTURED_AT = '2026-12-04T20:18:22.312Z';

/** Answer the adapter's own queries with the recorded responses. */
function readerFor(rowsByDataset, { order = 'desc' } = {}) {
  return async (url, { dataset }) => {
    const rows = rowsByDataset[dataset.id] ?? [];
    return {
      rows: order === 'asc' ? [...rows].reverse() : rows,
      retrievedAt: CAPTURED_AT,
      requestRetrievedAt: CAPTURED_AT,
      stale: false,
    };
  };
}

const readRows = readerFor({ 'vutn-jzwm': ED, 'f3zz-zga5': ARI, 'atcp-73re': WASTEWATER });

test('the recorded CDC responses parse to the released week', async () => {
  const live = await fetchLiveSignals({ readRows, now: new Date(CAPTURED_AT) });
  assert.equal(live.weekEnding, '2026-11-28', 'the newest week in the recording is the week the site published');
  assert.equal(live.statesWithData, 51, 'every jurisdiction carries usable observations');
});

test('the national row and the territories in the real response are not read as states', async () => {
  const live = await fetchLiveSignals({ readRows, now: new Date(CAPTURED_AT) });
  assert.equal(live.signalsByAbbr.size, 51, 'no phantom jurisdiction');
  assert.equal(live.signalsByAbbr.has('US'), false, 'the United States row is not a state');
  for (const territory of ['PR', 'GU', 'VI', 'AS', 'MP']) {
    assert.equal(live.signalsByAbbr.has(territory), false, `${territory} is not a US state`);
  }
});

test('the emergency-departments and activity-level signals both contribute', async () => {
  const live = await fetchLiveSignals({ readRows, now: new Date(CAPTURED_AT) });
  const alabama = live.signalsByAbbr.get('AL');
  assert.equal(alabama.provenance.metrics.edVisits.status, 'available');
  assert.equal(alabama.provenance.metrics.edVisits.contributes, true);
  assert.equal(alabama.provenance.metrics.ari.status, 'available');
  assert.equal(alabama.provenance.metrics.ari.contributes, true);
  assert.equal(alabama.ariLabel, 'Moderate', 'CDC\'s own label for Alabama in that week');
  assert.equal(alabama.edCombinedSeries.length, 1, 'the recording carries one week');
});

test('the newest week is taken from the newest row, whatever order the rows arrive in', async () => {
  const reversed = await fetchLiveSignals({ readRows: readerFor({ 'vutn-jzwm': ED, 'f3zz-zga5': ARI, 'atcp-73re': WASTEWATER }, { order: 'asc' }), now: new Date(CAPTURED_AT) });
  assert.equal(reversed.weekEnding, '2026-11-28');
});

test('a lagging feed is labelled stale instead of being used silently', async () => {
  // The wastewater recording is a September week: it must not pass for the
  // current reading, and it must not hold the snapshot back either.
  const live = await fetchLiveSignals({ readRows, now: new Date(CAPTURED_AT) });
  const california = live.signalsByAbbr.get('CA');
  assert.equal(california.provenance.metrics.wastewater.status, 'stale');
  assert.equal(california.provenance.metrics.wastewater.reason, 'observation-age');
  assert.equal(california.provenance.metrics.wastewater.contributes, false);
  assert.equal(california.weekEnding, '2026-11-28', 'the released week still leads');
  assert.equal(live.signalsByAbbr.get('AL').provenance.metrics.wastewater.status, 'missing', 'a state with no wastewater rows has no reading');
});

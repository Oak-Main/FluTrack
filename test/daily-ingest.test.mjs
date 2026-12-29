import test from 'node:test';
import assert from 'node:assert/strict';
import { publicIngest, hospitalSection, stateAdmissionsSection, dailyStamp } from '../build/lib/daily-ingest.mjs';
import { assertCurrentScheduled, shouldDeploy } from '../build/rebuild-gate.mjs';
import { layout } from '../build/lib/layout.mjs';
import { publicationMatches } from '../build/verify-daily-publication.mjs';

const now = new Date('2026-12-03T20:48:00Z');
const week = '2026-11-21';
const laterWeek = '2026-11-28';
const checked = '2026-12-03T20:18:40.000Z';
function example() {
  const feeds = ['nssp_ed', 'nssp_ari', 'nhsn_levels', 'nhsn_hrd', 'nhsn_hrd_prelim', 'nwss_wval'];
  const sources = Object.fromEntries(feeds.map((key) => [key, { ok: true, latest_week: week, latest_geos: key === 'nwss_wval' ? 507 : 51 }]));
  Object.assign(sources.nhsn_hrd, { national_admissions: { influenza: 200 }, state_admissions: { CA: { influenza: 30 }, DC: { covid: 3 } } });
  Object.assign(sources.nhsn_hrd_prelim, { latest_week: laterWeek, national_admissions: { influenza: 240, covid: 40, rsv: 0 },
    state_admissions: { CA: { influenza: 42, covid: 0, rsv: -2 } } });
  const run = { confirmed: true, finished_at: checked, scheduled_for: '2026-12-03T20:17:00.000Z', trigger: 'scheduled', sources };
  return { worker: 'flutrack-ingest', last_confirmed: run, scheduled_run: { ...run } };
}

test('latest admissions retain release, geography, missing values and published zero counts', () => {
  const health = example();
  const receipt = publicIngest(health, now);
  assert.equal(receipt.nationalAdmissions.weekEnding, laterWeek);
  assert.deepEqual(receipt.nationalAdmissions.counts, { influenza: 240, covid: 40, rsv: 0 });
  assert.deepEqual(receipt.stateAdmissions.CA.counts, { influenza: 42, covid: 0, rsv: null });
  assert.deepEqual([receipt.stateAdmissions.DC.weekEnding, receipt.stateAdmissions.DC.preliminary], [week, false]);
  assert.match(stateAdmissionsSection(receipt, { abbr: 'CA', name: 'California' }), /Unavailable/);
  assert.equal(stateAdmissionsSection(receipt, { abbr: 'AK', name: 'Alaska' }), '');
  health.last_confirmed.sources.nhsn_hrd.latest_week = laterWeek;
  assert.equal(publicIngest(health, now).nationalAdmissions.counts.influenza, 200);
  assert.equal(publicIngest(health, now).stateAdmissions.CA.preliminary, false);
});

test('an old confirmation keeps its date and shows as overdue; incomplete pulls cannot supply a check', () => {
  const h = example();
  const old = publicIngest(h, now.getTime() + 3 * 86_400_000);
  assert.equal(old.checkedAt, checked);
  assert.equal(old.overdue, true);
  delete h.last_confirmed.sources.nwss_wval;
  assert.throws(() => publicIngest(h, now), /nwss_wval/);
  h.last_confirmed.confirmed = false;
  assert.throws(() => publicIngest(h, now), /confirmed/);
  assert.equal(hospitalSection(null), '');
});

test('a same-week revision deploys; an earlier observation week cannot win on a new check alone', () => {
  const built = { kind: 'live', weekEnding: week, ingestCheckedAt: checked };
  const prior = { ...built, ingestCheckedAt: '2026-12-02T20:18:00.000Z' };
  assert.equal(shouldDeploy({ built, deployed: prior }).deploy, true);
  assert.equal(shouldDeploy({ built, deployed: built }).deploy, false);
  assert.equal(shouldDeploy({ built, deployed: { ...prior, weekEnding: laterWeek } }).deploy, false);
  assert.equal(shouldDeploy({ built: { ...built, weekEnding: laterWeek }, deployed: prior, dailyConfirmed: false }).deploy, true);
  assert.equal(shouldDeploy({ built, deployed: prior, dailyConfirmed: false }).deploy, false);
  assert.equal(shouldDeploy({ built: { ...built, ingestOverdue: true }, deployed: built, dailyConfirmed: false }).deploy, true);
});

test('scheduled publication needs the matching completed slot, including after UTC midnight', () => {
  const receipt = publicIngest(example(), now);
  assert.doesNotThrow(() => assertCurrentScheduled(receipt, now));
  assert.doesNotThrow(() => assertCurrentScheduled(receipt, new Date('2026-12-04T01:00:00Z')));
  assert.throws(() => assertCurrentScheduled({ ...receipt, trigger: 'manual', scheduledCheck: null }, now), /Missing confirmed/);
  const checkedAfterSchedule = { ...receipt, trigger: 'manual', scheduledFor: null, checkedAt: '2026-12-03T20:27:00Z',
    scheduledCheck: { scheduledFor: receipt.scheduledFor, checkedAt: receipt.checkedAt, confirmed: true } };
  assert.doesNotThrow(() => assertCurrentScheduled(checkedAfterSchedule, now));
  checkedAfterSchedule.scheduledCheck.confirmed = false;
  assert.throws(() => assertCurrentScheduled(checkedAfterSchedule, now), /Missing confirmed/);
  assert.throws(() => assertCurrentScheduled(receipt, new Date('2026-12-04T20:48:00Z')), /Missing confirmed/);
});

test('public verification catches stale HTML and mismatched or absent JSON receipts', () => {
  const receipt = publicIngest(example(), now);
  const snapshot = { kind: 'live', weekEnding: week, ingestCheckedAt: checked };
  const header = `<div data-week="${week}"></div>`;
  const html = header + dailyStamp(receipt) + hospitalSection(receipt);
  assert.equal(publicationMatches(snapshot, snapshot, receipt, html), true);
  assert.equal(publicationMatches(snapshot, snapshot, receipt, html.replace('<dd>240</dd>', '<dd>200</dd>')), false);
  assert.equal(publicationMatches(snapshot, { ...snapshot, ingestCheckedAt: '2026-12-02' }, receipt, html), false);
  assert.equal(publicationMatches(snapshot, snapshot, null, html), false);
  assert.equal(publicationMatches({ ...snapshot, ingestOverdue: true }, snapshot, receipt, html), false);
  assert.equal(publicationMatches(snapshot, snapshot, receipt, html.replace('Checked daily.', 'A newer full check is overdue.')), false);
  const independent = { kind: 'live', weekEnding: week };
  assert.equal(publicationMatches(independent, independent, null, header), true);
});

test('homepage verification tolerates presentation attributes but still checks reader-visible evidence', () => {
  const receipt = publicIngest(example(), now);
  const snapshot = { kind: 'live', weekEnding: week, ingestCheckedAt: checked };
  const html = `<main data-week="${week}">${dailyStamp(receipt)}${hospitalSection(receipt)}</main>`;
  const matches = page => publicationMatches(snapshot, snapshot, receipt, page);
  const restyled = html.replace(' data-aeo-interactive="true"', '').replace('tabindex="-1"', 'tabindex="0"')
    .replace('<dd>240', '<dd class="figure">240').replace('class="daily-stamp"', 'data-aeo-interactive="true" class="daily-stamp"');
  assert.equal(matches(restyled), true);
  assert.equal(matches(`<!--${html}-->`), false);
  assert.equal(matches(`<template>${html}</template>`), false);
  assert.equal(matches(`<script type="application/json">${html}</script>`), false);
  assert.equal(matches(`<!--${html}`), false);
  assert.equal(matches(html.replace('>240<', '>24<!-- omitted -->0<')), false);
  for (const [from, to] of [
    ['>240<', '>230<'], ['>0<', '>Unavailable<'], ['Preliminary CDC release', 'Final CDC release'],
    ['>Flu<', '>RSV<'], ['51 jurisdictions', '49 jurisdictions'], ['vutn-jzwm', 'other-feed'],
    [`datetime="${laterWeek}"`, `datetime="${week}"`], ['Checked daily.', 'Overdue.'],
    ['id="hospital-admissions"', 'id="not-admissions"'], ['<dd>', '<dd hidden>'],
  ]) {
    assert.notEqual(restyled.replace(from, to), restyled, from);
    assert.equal(matches(restyled.replace(from, to)), false, from);
  }
});

test('publication evidence cannot come from nested templates, hidden ancestors or quoted attribute text', () => {
  const receipt = publicIngest(example(), now);
  const snapshot = { kind: 'live', weekEnding: week, ingestCheckedAt: checked };
  const body = dailyStamp(receipt) + hospitalSection(receipt);
  const html = `<main data-week="${week}">${body}</main>`;
  const matches = page => publicationMatches(snapshot, snapshot, receipt, page);
  assert.equal(matches(`<!DOCTYPE html><html><head><script>const x = '<p>not evidence</p>';</script></head><body>${html}</body></html>`), true);
  assert.equal(matches(layout({ path: '/', title: 'Publication fixture', body: html })), true);
  assert.equal(matches(`<svg aria-hidden="true"><path d="M1 1"/><g><path d="M2 2"/></g></svg>${html}`), true);
  assert.equal(matches(`<div hidden/>${html}`), false);
  assert.equal(matches(`<template><template></template>${html}</template>`), false);
  assert.equal(matches(`<div hidden>${html}</div>`), false);
  assert.equal(matches(`<div aria-hidden="true">${html}</div>`), false);
  assert.equal(matches(`<div style="display: none">${html}</div>`), false);
  assert.equal(matches(`<div hidden><div>${html}</div></div>`), false);
  assert.equal(matches(`<div title='data-week="${week}"'>${body}</div>`), false);
  assert.equal(matches(`<textarea>${html}</textarea>`), false);
  assert.equal(matches(`<script data-example=">">${html}</script>`), false);
  assert.equal(matches(`<template aria-label=">">${html}</template>`), false);
  assert.equal(matches(`<main data-week="${week}">${body.replace('>240<', '>24<!-- ignored -->0<')}</main>`), false);
});

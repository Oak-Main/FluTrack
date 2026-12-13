import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assessFreshness,
  CDC_PUBLISHING_INTERVAL_DAYS,
  CDC_PUBLISHING_INTERVAL_SOURCE,
  CDC_PUBLISHING_INTERVAL_VERIFIED,
  expectedLatestWeek,
} from '../build/lib/publishing-interval.mjs';
import { assessPublication } from '../build/staleness-alarm.mjs';
import { states } from '../src/scripts/states-data.js';

// The rule this file pins: FluTrack's newest data point must not be behind the
// release CDC has published. The interval is the source's own weekly cadence,
// read from CDC's own page — see build/lib/publishing-interval.mjs.

const CLI = fileURLToPath(new URL('../build/staleness-alarm.mjs', import.meta.url));
const at = (iso) => new Date(iso);
const NOW = at('2026-12-05T02:11:00Z');

/** The week the CDC release of Dec. 4 carried. */
const RELEASE_WEEK = '2026-11-28';

const JURISDICTIONS = Object.fromEntries(states.map(({ abbr }) => [abbr, { weekEnding: RELEASE_WEEK, ariLevel: 1 }]));

/** A snapshot shaped the way build/lib/live-snapshot.mjs writes one. */
const live = (over = {}) => ({
  kind: 'live',
  weekEnding: RELEASE_WEEK,
  sources: ['NSSP Emergency Department Visits'],
  states: Object.fromEntries(Object.entries(JURISDICTIONS).map(([abbr, signal]) => [abbr, { ...signal, weekEnding: over.weekEnding || RELEASE_WEEK }])),
  ...over,
});

/** Hand a snapshot to a callback as a file on disk, then remove it. */
function withSnapshotFile(value, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'publishing-interval-'));
  try {
    const file = join(dir, 'snapshot.json');
    writeFileSync(file, JSON.stringify(value));
    return fn(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const runCli = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });

test('the publishing interval is the source\'s own weekly cadence, and it is cited', () => {
  assert.equal(CDC_PUBLISHING_INTERVAL_DAYS, 7, 'CDC publishes weekly');
  assert.match(CDC_PUBLISHING_INTERVAL_SOURCE, /^https:\/\/www\.cdc\.gov\//, 'the evidence must be CDC\'s own page');
  assert.match(CDC_PUBLISHING_INTERVAL_VERIFIED, /^\d{4}-\d{2}-\d{2}$/, 'the evidence carries the date it was read');
});

test('the expected week advances with the Friday release', () => {
  assert.equal(expectedLatestWeek(at('2026-12-04T00:30:00Z')), '2026-11-21', 'Friday has not ended, so Friday\'s release is not expected yet');
  assert.equal(expectedLatestWeek(at('2026-12-04T20:18:00Z')), '2026-11-21', 'the pull slot is still inside Friday');
  assert.equal(expectedLatestWeek(at('2026-12-05T02:11:00Z')), '2026-11-28', 'once Friday has ended its release is expected');
  assert.equal(expectedLatestWeek(at('2026-12-12T00:30:00Z')), '2026-12-05', 'the next Friday brings the next week');
});

test('the newest published week stays fresh for the whole cycle', () => {
  // Every day between the Dec. 4 release and the next one. The rule must not
  // fire in between: a weekly source is seven days older by design.
  for (const day of ['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']) {
    const result = assessFreshness(RELEASE_WEEK, at(`${day}T12:00:00Z`));
    assert.equal(result.ok, true, `${day}: ${result.reason}`);
  }
});

test('a missed release fails as soon as it is missed', () => {
  const result = assessFreshness(RELEASE_WEEK, at('2026-12-12T00:30:00Z'));
  assert.equal(result.ok, false);
  assert.equal(result.weeksBehind, 1);
  assert.equal(result.expectedWeek, '2026-12-05');
  assert.match(result.reason, /1 publishing interval\(s\) behind the newest published week 2026-12-05/);
});

test('a week the source published ahead of the schedule is fresh', () => {
  const result = assessFreshness('2026-12-05', at('2026-12-12T00:30:00Z'));
  assert.equal(result.ok, true, result.reason);
});

test('a release the source did not publish is not held against the site', () => {
  const result = assessFreshness(RELEASE_WEEK, at('2026-12-12T00:30:00Z'), { skipped: ['2026-12-05'] });
  assert.equal(result.ok, true, result.reason);
});

test('a malformed or future-dated week fails closed', () => {
  assert.equal(assessFreshness('11/28/2026', NOW).ok, false);
  assert.equal(assessFreshness('', NOW).ok, false);
  assert.equal(assessFreshness(undefined, NOW).ok, false);
  assert.match(assessFreshness('2027-01-01', NOW).reason, /dated after/);
});

test('the recorded CDC capture is fresh when it was taken and stale one release later', () => {
  // test/fixtures/cdc/vutn-jzwm-2026-11-28.json is the response the site read
  // on Dec. 4, 2026. Its week must pass the rule on that Friday and fail it
  // once the next release has been published.
  const rows = JSON.parse(readFileSync(new URL('./fixtures/cdc/vutn-jzwm-2026-11-28.json', import.meta.url), 'utf8'));
  const weeks = [...new Set(rows.map((row) => String(row.week_end).slice(0, 10)))];
  assert.deepEqual(weeks, [RELEASE_WEEK], 'the recorded capture carries the released week');
  assert.equal(assessFreshness(weeks[0], at('2026-12-04T20:18:22Z')).ok, true, 'fresh on the day it was captured');
  assert.equal(assessFreshness(weeks[0], at('2026-12-12T00:30:00Z')).ok, false, 'stale once the next release exists');
});

test('production is judged stale when it is a publishing interval behind', () => {
  const result = assessPublication(live(), { now: at('2026-12-12T00:30:00Z') });
  assert.equal(result.ok, false);
  assert.match(result.reason, /behind the newest published week 2026-12-05/);
});

test('production serving the newest published week passes', () => {
  const result = assessPublication(live(), { now: NOW });
  assert.equal(result.ok, true, result.reason);
  assert.match(result.reason, /live CDC week ending 2026-11-28/);
});

test('the watchdog CLI fails when production missed a release, and passes when it did not', () => {
  withSnapshotFile(live(), (file) => {
    const fresh = runCli(['--file', file, '--now', '2026-12-05']);
    assert.equal(fresh.status, 0, fresh.stdout + fresh.stderr);
    assert.match(fresh.stdout, /^PASS: live CDC week ending 2026-11-28/m);

    const missed = runCli(['--file', file, '--now', '2026-12-12']);
    assert.equal(missed.status, 1);
    assert.match(missed.stdout, /^FAIL: week ending 2026-11-28 is 1 publishing interval\(s\) behind/m);
  });
});

test('the watchdog CLI accepts an operator override for a release CDC did not publish', () => {
  withSnapshotFile(live(), (file) => {
    const run = runCli(['--file', file, '--now', '2026-12-12', '--expect-week', '2026-11-28']);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.equal(runCli(['--file', file, '--expect-week', 'soon']).status, 2);
  });
});

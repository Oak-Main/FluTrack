// ===========================================================================
// The source's publishing interval — when a newer CDC week is due.
//
// FluTrack shows a weekly observation week, so "is the site stale?" cannot be
// answered by a calendar guess: the newest week the source has published
// depends on the source's own release schedule.
//
// EVIDENCE (read 2026-12-05):
//
//   https://www.cdc.gov/respiratory-viruses/data/index.html
//     "This site is updated on Fridays."
//     "Weekly national summary — Reported on Friday, December 4, 2026"
//     Page footer: "Updated: December 4, 2026"
//
//   The release published on Friday F carries the week ending the previous
//   Saturday, F - 6 days. The Dec. 4 release was already in CDC's datasets
//   when FluTrack's own 20:17 UTC Friday pull ran: the ARI rows carried
//   date_updated 2026-12-04 17:01 UTC and the wastewater rows 2026-12-04
//   11:02 UTC.
//
// So the publishing interval is 7 days, and the release for that Friday is
// expected from the end of that Friday onward. A site whose newest data point
// is a full interval behind the release it should already be showing has
// missed a release — that is what this module judges.
//
// Every staleness ceiling elsewhere in this repository is 21 days: three
// publishing intervals. A missed release therefore stayed invisible for up to
// three weeks, with the provenance badge still reading "Live CDC data" and CI
// green. This module is the missing, interval-sized gate.
//
// Everything here is pure: a clock in, a verdict out. Nothing reads the
// network, so the same function serves the production watchdog, the build and
// the unit tests.
// ===========================================================================

import { observationAgeDays } from '../../src/scripts/data-sources.js';

/** Days between two CDC releases. Weekly, per the evidence above. */
export const CDC_PUBLISHING_INTERVAL_DAYS = 7;

/** The source's own page that states the release cadence. */
export const CDC_PUBLISHING_INTERVAL_SOURCE = 'https://www.cdc.gov/respiratory-viruses/data/index.html';

/** When that page was read for this repository. */
export const CDC_PUBLISHING_INTERVAL_VERIFIED = '2026-12-05';

/** Friday. */
export const CDC_RELEASE_WEEKDAY = 5;

/**
 * The release published on Friday F carries the week ending F - 6 days (the
 * previous Saturday). The next release lands a full interval later.
 */
export const CDC_RELEASE_LAG_DAYS = 6;

/**
 * Release weeks CDC did not publish. A skipped release must not be held
 * against the site: the newest week the source has published simply stays
 * one interval older for that week. Empty unless a skip is verified against
 * the source; each entry is a week-ending date, and each needs a comment
 * saying where the skip was confirmed.
 */
export const CDC_SKIPPED_RELEASE_WEEKS = Object.freeze([]);

const DAY_MS = 86_400_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** An ISO date, or null when the input is not one. */
function isoDate(value) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return null;
  const t = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === value ? value : null;
}

/** Whole days between two ISO dates (later minus earlier). */
function daysBetween(later, earlier) {
  return Math.round((Date.parse(`${later}T00:00:00Z`) - Date.parse(`${earlier}T00:00:00Z`)) / DAY_MS);
}

/**
 * The week-ending date the source is expected to have published by `now`.
 *
 * The most recent Friday whose day has already ended in UTC fixes the
 * release; that release carries the week ending six days earlier.
 *
 * @param {Date} now
 * @param {{ skipped?: string[] }} [options] release weeks the source did not publish
 * @returns {string|null} a YYYY-MM-DD week-ending date, or null for an invalid clock
 */
export function expectedLatestWeek(now = new Date(), { skipped = CDC_SKIPPED_RELEASE_WEEKS } = {}) {
  const t = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(t.getTime())) return null;

  // The most recent Friday on or before today (UTC).
  const friday = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()));
  friday.setUTCDate(friday.getUTCDate() - ((friday.getUTCDay() - CDC_RELEASE_WEEKDAY + 7) % 7));
  // A Friday that has not ended yet has not released either.
  if (friday.getTime() + DAY_MS - 1 > t.getTime()) friday.setUTCDate(friday.getUTCDate() - 7);

  const skips = new Set(skipped);
  for (let week = new Date(friday.getTime() - CDC_RELEASE_LAG_DAYS * DAY_MS); ; week.setUTCDate(week.getUTCDate() - CDC_PUBLISHING_INTERVAL_DAYS)) {
    const iso = week.toISOString().slice(0, 10);
    if (!skips.has(iso)) return iso;
  }
}

/**
 * Is the newest data point still the one the source has published?
 *
 * Fresh means the site's week is not behind the newest published week. A site
 * one full publishing interval behind has missed a release; a site ahead (CDC
 * published early) is fresh.
 *
 * @param {string} weekEnding the site's newest observation week
 * @param {Date} [now]
 * @param {{ skipped?: string[], expectedWeek?: string }} [options]
 *   `skipped` names release weeks the source did not publish; `expectedWeek`
 *   overrides the expectation outright (the watchdog's --expect-week).
 * @returns {{ ok: boolean, reason: string, ageDays: number|null, expectedWeek: string|null, weeksBehind: number }}
 */
export function assessFreshness(weekEnding, now = new Date(), { skipped = CDC_SKIPPED_RELEASE_WEEKS, expectedWeek: expectedOverride = null } = {}) {
  const expectedWeek = expectedOverride ?? expectedLatestWeek(now, { skipped });
  const week = isoDate(String(weekEnding ?? ''));
  const ageDays = week === null ? null : observationAgeDays(week, now);
  if (week === null) {
    return { ok: false, reason: `no valid week-ending date (got ${JSON.stringify(weekEnding ?? null)})`, ageDays: null, expectedWeek, weeksBehind: null };
  }
  if (ageDays !== null && ageDays < 0) {
    return { ok: false, reason: `week ending ${week} is dated after ${new Date(now).toISOString().slice(0, 10)}`, ageDays, expectedWeek, weeksBehind: 0 };
  }
  if (expectedWeek === null) {
    return { ok: false, reason: 'the clock is not a usable date', ageDays, expectedWeek: null, weeksBehind: null };
  }
  if (week >= expectedWeek) {
    return { ok: true, reason: `week ending ${week} is the newest published week (${expectedWeek})`, ageDays, expectedWeek, weeksBehind: 0 };
  }
  const weeksBehind = Math.round(daysBetween(expectedWeek, week) / CDC_PUBLISHING_INTERVAL_DAYS);
  return {
    ok: false,
    reason: `week ending ${week} is ${weeksBehind} publishing interval(s) behind the newest published week ${expectedWeek} (interval ${CDC_PUBLISHING_INTERVAL_DAYS} days)`,
    ageDays,
    expectedWeek,
    weeksBehind,
  };
}

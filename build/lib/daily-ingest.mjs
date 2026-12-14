import { escapeHtml, formatDate } from '../../src/scripts/util.js';
import { states } from '../../src/scripts/states-data.js';

const HEALTH_URL = 'https://flutrack-ingest.kevynsgrin.workers.dev/health';
const DAY = 86_400_000;
const FEEDS = {
  nssp_ed: ['Emergency department visits', 'vutn-jzwm'],
  nssp_ari: ['Acute respiratory illness activity', 'f3zz-zga5'],
  nhsn_levels: ['Hospital admission levels', 'vdzy-6i9v'],
  nhsn_hrd: ['Hospital admissions, final', 'ua7e-t2fy'],
  nhsn_hrd_prelim: ['Hospital admissions, preliminary', 'mpgq-jmmr'],
  nwss_wval: ['Wastewater viral activity', 'atcp-73re'],
};

/** Publish only the dated, public fields from a completed, full-source pull. */
export function publicIngest(health, now = Date.now()) {
  const run = health?.last_confirmed;
  const checked = Date.parse(run?.finished_at);
  if (health?.worker !== 'flutrack-ingest' || run?.confirmed !== true ||
      !Number.isFinite(checked) || checked > Number(now) + 60_000 ||
      !['scheduled', 'manual'].includes(run.trigger)) throw new Error('A valid confirmed CDC ingest is required');
  const sources = {};
  const releases = [];
  for (const [key, [label, dataset]] of Object.entries(FEEDS)) {
    const feed = run.sources?.[key];
    const date = feed?.latest_week;
    if (feed?.ok !== true || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isInteger(feed.latest_geos) || feed.latest_geos < 1) throw new Error(`Incomplete CDC receipt for ${key}`);
    sources[key] = { label, dataset, weekEnding: date, areas: feed.latest_geos, unit: key === 'nwss_wval' ? 'counties' : 'jurisdictions' };
    if (key === 'nhsn_hrd' || key === 'nhsn_hrd_prelim') {
      releases.push({ weekEnding: date, preliminary: key === 'nhsn_hrd_prelim', dataset, feed });
    }
  }
  // The confirmed/final release wins when it covers the same week.
  releases.sort((a, b) => b.weekEnding.localeCompare(a.weekEnding) || Number(a.preliminary) - Number(b.preliminary));
  function latestAdmissions(abbr) {
    for (const { weekEnding, preliminary, dataset, feed } of releases) {
      const raw = abbr ? feed.state_admissions?.[abbr] : feed.national_admissions;
      const counts = {};
      for (const virus of ['influenza', 'covid', 'rsv']) {
        const n = raw?.[virus];
        counts[virus] = Number.isSafeInteger(n) && n >= 0 ? n : null;
      }
      if (Object.values(counts).some((n) => n !== null)) return { weekEnding, preliminary, dataset, counts };
    }
    return null;
  }
  const stateAdmissions = {};
  for (const state of states) {
    const entry = latestAdmissions(state.abbr);
    if (entry) stateAdmissions[state.abbr] = entry;
  }
  const scheduled = health.scheduled_run;
  const scheduledCheck = scheduled?.trigger === 'scheduled' ? {
    confirmed: scheduled.confirmed === true, scheduledFor: scheduled.scheduled_for, checkedAt: scheduled.finished_at,
  } : null;
  const overdue = Number(now) - checked > 1.5 * DAY ||
    (scheduledCheck?.confirmed === false && Date.parse(scheduledCheck.checkedAt) > checked);
  return { checkedAt: new Date(checked).toISOString(), trigger: run.trigger, scheduledFor: run.scheduled_for ?? null, scheduledCheck,
    overdue, sources, nationalAdmissions: latestAdmissions(), stateAdmissions };
}

export async function fetchDailyIngest() {
  const response = await fetch(HEALTH_URL, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`CDC ingest receipt returned HTTP ${response.status}`);
  return publicIngest(await response.json());
}

const datasetLink = (id) => `https://data.cdc.gov/d/${id}`;
export function checkedTime(receipt) {
  const date = receipt.checkedAt;
  return `<time datetime="${date}">${formatDate(date.slice(0, 10))} at ${date.slice(11, 16)} UTC</time>`;
}

export function dailyStamp(receipt) {
  return `<p class="daily-stamp">Last confirmed CDC check · ${checkedTime(receipt)}. ${receipt.overdue ? 'A newer full check is overdue.' : 'Checked daily.'}</p>`;
}

export function dailyCoverage(receipt) {
  if (!receipt) return '';
  const rows = Object.values(receipt.sources).map((s) => `<tr><th scope="row"><a href="${datasetLink(s.dataset)}">${s.label}</a></th><td><time datetime="${s.weekEnding}">${formatDate(s.weekEnding)}</time></td><td>${s.areas} ${s.unit}</td></tr>`).join('');
  return `<details class="daily-coverage" id="daily-sources">
    <summary>Dates and coverage for all six CDC feeds</summary>
    <p>FluTrack checked these feeds on ${checkedTime(receipt)}. Coverage counts refer to the latest week shown for each feed.</p>
    <table><caption class="visually-hidden">CDC observation weeks and geographic coverage</caption>
      <thead><tr><th scope="col">CDC feed</th><th scope="col">Week ending</th><th scope="col">Coverage</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </details>`;
}

function admissionFigures(entry) {
  if (!entry) return '';
  const labels = { influenza: 'Flu', covid: 'COVID-19', rsv: 'RSV' };
  const numbers = Object.entries(labels).map(([virus, label]) => {
    const count = entry.counts[virus];
    return `<div><dt>${label}</dt><dd>${count === null ? '<small>Unavailable</small>' : count.toLocaleString('en-US')}</dd></div>`;
  }).join('');
  return `<p class="admission-period">Week ending <time datetime="${entry.weekEnding}">${formatDate(entry.weekEnding)}</time> · ${entry.preliminary ? 'Preliminary CDC release' : 'Final CDC release'}</p>
    <dl class="admission-totals">${numbers}</dl>`;
}

export function stateAdmissionsSection(receipt, state) {
  const entry = receipt?.stateAdmissions?.[state.abbr];
  if (!entry) return '';
  return `<section id="state-hospital-admissions" data-aeo-interactive="true" aria-labelledby="state-admissions-title"><div class="section-head section-rule"><h2 id="state-admissions-title">Hospital admissions in ${escapeHtml(state.name)}</h2></div>
    ${admissionFigures(entry)}<p class="hospital-caption">New hospital admissions with laboratory-confirmed infection, as reported to CDC.${entry.preliminary ? ' CDC may revise these preliminary counts.' : ''} <a href="${datasetLink(entry.dataset)}">CDC hospital data</a></p></section>`;
}

export function hospitalSection(receipt) {
  if (!receipt) return '';
  const entry = receipt.nationalAdmissions;
  return `<section class="section hospital-report" id="hospital-admissions" data-aeo-interactive="true" tabindex="-1" aria-labelledby="hospital-title">
    <div class="container"><div class="section-head section-rule"><h2 id="hospital-title">U.S. hospital admissions</h2></div>
    ${entry ? `${admissionFigures(entry)}<p class="hospital-caption">New hospital admissions with laboratory-confirmed infection, as reported in CDC’s U.S. total.${entry.preliminary ? ' CDC may revise these preliminary counts.' : ''} <a href="${datasetLink(entry.dataset)}">CDC hospital data</a></p>` : '<p>CDC’s U.S. admissions totals are unavailable for the latest releases.</p>'}
    ${dailyCoverage(receipt)}</div></section>`;
}

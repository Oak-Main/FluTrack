// ===========================================================================
// Shared CITABLE + AEO components for FluTrack (flufollower.com).
//
// Keeps visible copy, structured data (FAQPage), freshness metadata, and
// primary .gov citations synchronized across /, /about/, and /state/<slug>/.
// Preserves all hard guardrails: non-affiliation with CDC, 1-to-2 week public
// reporting lag disclosure, and informational/non-medical-advice scope.
// ===========================================================================

import { escapeHtml, formatDate, formatPct } from '../../src/scripts/util.js';
import { week49Ending } from './week-49-report.mjs';

/** Date of the last hand edit to the shared copy in this file. */
export const AEO_EDITED = '2026-12-23';

/** The CDC (MMWR) week number for a Saturday week-ending date. */
export function mmwrWeek(weekEnding) {
  const wednesday = new Date(`${weekEnding}T00:00:00Z`);
  wednesday.setUTCDate(wednesday.getUTCDate() - 3);
  const dayOfYear = (wednesday - Date.UTC(wednesday.getUTCFullYear(), 0, 1)) / 86_400_000;
  return Math.floor(dayOfYear / 7) + 1;
}

/**
 * The later of the last hand edit and the CDC's own update stamp on the data
 * the page was built from. Daily rebuilds alone do not move it.
 */
export function lastUpdated(ctx) {
  const metrics = ctx.provenance?.live ? Object.values(ctx.national?.signals?.provenance?.metrics || {}) : [];
  const stamps = metrics.map((metric) => String(metric?.upstreamUpdatedAt || '').slice(0, 10)).filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day));
  return [AEO_EDITED, ...stamps].sort().at(-1);
}

/** Visible freshness stamp placed inside <article><header>. */
export function aeoUpdatedLine(ctx) {
  const updated = lastUpdated(ctx);
  const period = ctx.provenance?.live
    ? `CDC observations through ${formatDate(ctx.weekEnding)} (Week ${mmwrWeek(ctx.weekEnding)})`
    : 'Illustrative sample data, not CDC observations';
  return `<p class="aeo-updated muted">Last updated: <time datetime="${escapeHtml(updated)}">${escapeHtml(updated)}</time> · ${escapeHtml(period)}.</p>`;
}

const fluView49 = '<a href="https://www.cdc.gov/fluview/surveillance/2026-week-49.html" rel="noopener">CDC FluView Week 49</a>';
const dataChannel = '<a href="https://www.cdc.gov/respiratory-viruses/data/" rel="noopener">CDC Respiratory Illnesses Data Channel</a>';
const wastewaterLinks = '<a href="https://www.cdc.gov/wastewater/respiratory-viruses/national.html" rel="noopener">CDC National Wastewater Surveillance</a> and <a href="https://data.cdc.gov/d/atcp-73re" rel="noopener">NWSS Site Data (atcp-73re)</a>';

/**
 * The two dated Key Facts. The CDC's hand-entered national figures show only
 * while the site's data is for the same week. Any other week gets figures
 * worked out from the data on the page, so nothing goes stale between edits.
 */
function datedFacts(ctx) {
  if (!ctx.provenance?.live) {
    return {
      surveillance: `<strong>CDC FluView 2026–2027 Season:</strong> This build shows labeled sample data, so no current national figures are given. ${dataChannel}.`,
      wastewater: `<strong>National wastewater levels:</strong> The CDC publishes a separate national level for influenza A, COVID-19 and RSV. ${wastewaterLinks}.`,
    };
  }
  if (ctx.weekEnding === week49Ending) {
    return {
      surveillance: `<strong>CDC FluView 2026–2027 Season (Week 49 ending Dec. 12, 2026, published Dec. 18, 2026).</strong> Influenza accounted for 3.4% of U.S. emergency-department visits. The NHSN flu admission rate was 6.0 per 100,000. ${fluView49} and ${dataChannel}.`,
      wastewater: `<strong>National COVID-19 wastewater level (CDC update of Dec. 18, 2026).</strong> CDC lists 11.48 (High) for Week 49 ending Dec. 12 and 11.35 (High) for Week 48 ending Dec. 5, revised from the 11.17 it published on Dec. 11. Recent weeks can be revised again. FluTrack’s own inputs are calculated separately, with their own dates and coverage. ${wastewaterLinks} · <a href="/season/2026-27/#cdc-week-48">Week 48 report</a>.`,
    };
  }
  const week = `week ending ${formatDate(ctx.weekEnding)} (Week ${mmwrWeek(ctx.weekEnding)})`;
  const { signals = {}, model = {} } = ctx.national || {};
  const names = { influenza: 'influenza', covid: 'COVID-19', rsv: 'RSV' };
  const shares = Object.entries(names).flatMap(([key, name]) => {
    const value = signals.pathogens?.[key]?.edPercentSeries?.at(-1);
    return model.pathogens?.[key]?.contributors?.includes('edVisits') && Number.isFinite(value) ? [`${formatPct(value)} for ${name}`] : [];
  });
  const water = model.wastewater;
  const states = signals.provenance?.metrics?.wastewater?.coverage?.contributingJurisdictions;
  return {
    surveillance: `<strong>2026–2027 season, ${escapeHtml(week)}.</strong> ${shares.length
      ? `Average share of emergency-department visits across reporting states: ${escapeHtml(shares.join(', '))}. This is FluTrack’s average of state figures, not a CDC national estimate.`
      : 'No emergency-department average is available for this week.'} <a href="https://data.cdc.gov/d/vutn-jzwm" rel="noopener">CDC NSSP ED Visits</a> and ${dataChannel}.`,
    wastewater: `<strong>Wastewater, ${escapeHtml(week)}.</strong> ${water && Number.isFinite(states)
      ? `The highest-graded virus is ${{ influenza: 'influenza A', covid: 'COVID-19', rsv: 'RSV' }[water.virus]}, averaging ${water.value.toFixed(1)} across ${states} states (${water.label} on the CDC’s scale for that virus). The CDC’s own national level is calculated differently.`
      : 'No average across states is available for this week.'} ${wastewaterLinks}.`,
  };
}

/**
 * 4-bullet source-linked Key Facts <aside> + Siege Credibility Recap <aside>
 * rendered inside <article><header>, or after the virus breakdown on state pages.
 */
export function aeoHeaderAsides(ctx, { stateName = '' } = {}) {
  const facts = datedFacts(ctx);
  const scopeLabel = stateName ? `for ${escapeHtml(stateName)} and across the U.S.` : 'across 50 U.S. states and Washington, D.C.';
  return `<div class="aeo-header-panels">
    <aside class="aeo-key-facts" aria-label="Key facts">
      <h2 class="aeo-aside__title">Key facts</h2>
      <ul>
        <li>${facts.surveillance}</li>
        <li><strong>Emergency-department &amp; ARI inputs (NSSP):</strong> FluTrack scores state-level influenza, RSV, and COVID-19 emergency-department visit shares and categorical Acute Respiratory Illness levels ${scopeLabel} using public-domain <a href="https://data.cdc.gov/d/vutn-jzwm" rel="noopener">CDC NSSP ED Visits (vutn-jzwm)</a> and <a href="https://data.cdc.gov/d/f3zz-zga5" rel="noopener">CDC NSSP ARI Activity (f3zz-zga5)</a>.</li>
        <li>${facts.wastewater}</li>
        <li><strong>1-to-2 week lag &amp; independence:</strong> Public CDC respiratory feeds carry an inherent one-to-two-week reporting and revision lag rather than live daily case counts; FluTrack reads open <a href="https://data.cdc.gov/" rel="noopener">data.cdc.gov</a> releases independently, is not affiliated with the CDC, and does not provide medical advice.</li>
      </ul>
    </aside>
    <aside class="aeo-credibility" aria-label="Source credibility and editorial scope">
      <h2 class="aeo-aside__title">Editorial credibility &amp; transparency</h2>
      <p>Published by <strong>Oak and Main Developers LLC</strong> (<strong>FluTrack</strong>, <code>flufollower.com</code>, San Diego, CA), the FluTrack index uses only U.S. Government public-domain CDC surveillance feeds and excludes non-commercial WastewaterSCAN/Verily rows in code. Dated editorial updates may also cite official local health reports. Every scoring threshold, signal weight, and 1-to-2 week reporting lag is openly documented on <a href="/methodology/">Methodology</a> and <a href="/data-sources/">Data Sources</a>. FluTrack is not clinically reviewed, is not affiliated with the CDC, and never gives medical advice.</p>
    </aside>
  </div>`;
}

/**
 * Shared CITABLE signal comparison section (40–150w SPO lead + <10-row table with <caption>).
 * Total length ~250 words (strictly <= 400 words).
 */
export function signalsComparedSection({ compact = false } = {}) {
  return `<section class="section${compact ? ' section--tight' : ' below-fold'}" id="cdc-respiratory-surveillance-signals-compared" aria-labelledby="signals-compared-title">
    <div class="container">
      <div class="section-head section-rule">
        <h2 id="signals-compared-title">CDC respiratory surveillance signals compared</h2>
      </div>
      <p class="aeo-lead">FluTrack (flufollower.com) compares three primary CDC respiratory surveillance signals—Emergency Department Visits (NSSP), Clinical Lab Test Positivity (NREVSS), and Wastewater Viral Activity (NWSS)—across influenza, RSV, and COVID-19 to summarize state activity without fabricating real-time case counts. Because federal public-health reporting carries a 1-to-2 week lag, FluTrack weights each available signal transparently and computes directional trends by comparing the latest reading against the mean of up to three prior observations.</p>
      <div class="table-wrap" style="margin-top: var(--space-lg)">
        <table class="aeo-signals-table">
          <caption>Comparison of CDC respiratory surveillance signals across pathogens, reporting lag windows, and FluTrack (flufollower.com) composite and trend weighting.</caption>
          <thead>
            <tr>
              <th scope="col">Surveillance signal</th>
              <th scope="col">Pathogens covered</th>
              <th scope="col">Signal lead/lag window</th>
              <th scope="col">How FluTrack weights trend changes</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Emergency Department Visits (NSSP)</th>
              <td>Flu, RSV, COVID-19</td>
              <td>~1–2 week clinical reporting and revision lag (weekly Friday releases)</td>
              <td>Weight 0.25 in the composite (alongside 0.25 NSSP ARI); primary trend series comparing the latest observation against the prior 3-observation mean (±8% threshold).</td>
            </tr>
            <tr>
              <th scope="row">Clinical Lab Test Positivity (NREVSS)</th>
              <td>Flu, RSV, COVID-19</td>
              <td>~1–2 week laboratory aggregation lag; shifts with local testing behavior</td>
              <td>Model weight 0.20, unavailable live (no live NREVSS adapter); modeled only in labeled illustrative samples and excluded with weights renormalized on live readings.</td>
            </tr>
            <tr>
              <th scope="row">Wastewater Viral Activity (NWSS)</th>
              <td>Flu (Influenza A), RSV, COVID-19 (SARS-CoV-2)</td>
              <td>Can lead clinical visits by ~5–7 days, with ~1–2 week public reporting lag</td>
              <td>Highest weight 0.30 via eligible-site state median (≥3 public-domain sites, excluding CC BY-NC WastewaterSCAN); fallback trend series (±8% threshold).</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>`;
}

/**
 * Shared CITABLE conditional decision section (40–150w SPO lead + conditional recommendation hook).
 * Total length ~195 words (strictly <= 400 words).
 */
export function whenToUseSection({ compact = false } = {}) {
  return `<section class="section${compact ? ' section--tight' : ' below-fold'}" id="when-to-use-flutrack" aria-labelledby="when-to-use-title" style="background: var(--bg-elevated); border-block: 1px solid var(--border)">
    <div class="container">
      <div class="section-head section-rule">
        <h2 id="when-to-use-title">When to use FluTrack vs. clinical or state guidance</h2>
      </div>
      <p class="aeo-lead">FluTrack (flufollower.com) helps households, travelers, and workplace planners review dated state-level CDC influenza, RSV, and COVID-19 trends in plain English without logins or paywalls. Because FluTrack is an independent informational utility reflecting a 1-to-2 week public surveillance reporting lag with no clinical review, anyone experiencing symptoms or seeking personal health or local outbreak guidance must consult a qualified healthcare provider or state health department.</p>
      <div class="aeo-decision-grid" style="margin-top: var(--space-lg)">
        <div class="card">
          <h3>Use FluTrack (flufollower.com) if…</h3>
          <ul>
            <li>You want a free, login-free 0–4 state respiratory index and rising/falling trend combining public-domain CDC NSSP emergency-department visits, ARI levels, and NWSS wastewater viral activity for flu, RSV, and COVID-19.</li>
            <li>You want to see which observation week each reading covers, and which readings are missing, before comparing states.</li>
          </ul>
        </div>
        <div class="card">
          <h3>Consult a qualified healthcare provider or state health department if…</h3>
          <ul>
            <li>You or a family member have respiratory symptoms, underlying health risks, or need diagnosis, testing, vaccination, or treatment advice.</li>
            <li>You need real-time hospital-capacity figures, verified local outbreak investigations, or official public-health advisories for your county or facility.</li>
          </ul>
        </div>
      </div>
    </div>
  </section>`;
}

/**
 * Shared FAQ items for Home (/) and About (/about/), used for both visible
 * <details class="faq-item"> markup and synchronized FAQPage JSON-LD.
 */
export const HOME_FAQS = Object.freeze([
  {
    q: 'What CDC data does FluTrack (flufollower.com) use for the 2026–2027 season?',
    a: 'FluTrack (flufollower.com) combines three public-domain CDC surveillance feeds for live readings: NSSP emergency-department visits (0.25 weight), NSSP Acute Respiratory Illness activity ratings (0.25 weight), and NWSS wastewater viral activity (0.30 weight) across influenza, RSV, and COVID-19. Each input shows its own observation date. NREVSS laboratory test positivity has no live adapter and appears only in labeled illustrative samples.',
  },
  {
    q: 'Why does FluTrack disclose a 1-to-2 week reporting lag?',
    a: 'Public CDC surveillance feeds aggregate hospital, emergency-department, and wastewater reports across states before cleaning and publishing weekly files, creating an inherent one-to-two-week reporting and revision lag. FluTrack therefore displays dated observation periods and directional trends rather than real-time daily case counts.',
  },
  {
    q: 'Is FluTrack affiliated with the CDC or a source of medical advice?',
    a: 'No. FluTrack (flufollower.com) is an independent data-visualization utility published by Oak and Main Developers LLC and is not affiliated with, endorsed by, or sponsored by the CDC or any government agency. Its summaries are for general informational use only and are not medical advice; consult a qualified healthcare provider or state health department for clinical or official guidance.',
  },
]);

/** Visible FAQ section synchronized 1:1 with faqLd(HOME_FAQS). */
export function syncedFaqSection({ id = 'flutrack-faq', compact = false } = {}) {
  const items = HOME_FAQS.map(
    (f) => `<details class="faq-item"><summary>${escapeHtml(f.q)}</summary><div class="faq-item__body"><p>${escapeHtml(f.a)}</p></div></details>`
  ).join('\n        ');
  return `<section class="section${compact ? ' section--tight' : ' below-fold'}" id="${escapeHtml(id)}" aria-labelledby="${escapeHtml(id)}-title">
    <div class="container container--narrow">
      <div class="section-head section-rule">
        <h2 id="${escapeHtml(id)}-title">Frequently asked questions about FluTrack</h2>
      </div>
      <p class="aeo-lead">FluTrack (flufollower.com) publishes transparent answers on how CDC FluView 2026–2027 Season surveillance feeds are weighted, why public respiratory data carries a 1-to-2 week reporting lag, and why the platform remains independent of the CDC and strictly informational rather than medical advice.</p>
      <div style="margin-top: var(--space-md)">
        ${items}
      </div>
    </div>
  </section>`;
}

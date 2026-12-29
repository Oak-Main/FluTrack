import { escapeHtml } from '../../src/scripts/util.js';
import { threatCard, pathogenTiles, signalRows, provenanceStrip } from '../../src/scripts/render.js';
import { usMap } from '../../src/scripts/map-render.js';
import { presentationModel } from '../../src/scripts/reading-provenance.js';
import { icon } from '../../src/scripts/icons.js';
import { trendDisclaimer, adSlot } from '../lib/partials.mjs';
import { websiteLd, organizationLd, datasetLd, webApplicationLd, faqLd } from '../lib/seo.mjs';
import { reportSection } from '../lib/report-section.mjs';
import { epidemicTrendHomeLine } from '../lib/epidemic-trend-render.mjs';
import { hospitalSection, dailyStamp } from '../lib/daily-ingest.mjs';
import { week47Ending, week47Report } from '../lib/week-47-report.mjs';
import { week48Ending, week48Report } from '../lib/week-48-report.mjs';
import { week49Ending, week49Report, week49CovidDirectionNote, sanMateoWeek49Report } from '../lib/week-49-report.mjs';
import { newJerseyWeek50Ending, newJerseyWeek50Report, nationalDec29Report } from '../lib/week-50-local-report.mjs';
import {
  aeoUpdatedLine,
  aeoHeaderAsides,
  signalsComparedSection,
  whenToUseSection,
  syncedFaqSection,
  HOME_FAQS,
} from '../lib/aeo.mjs';

const weeklyReports = new Map([
  [week47Ending, { id: 'cdc-week-47', render: week47Report }],
  [week48Ending, { id: 'cdc-week-48', render: week48Report }],
  [week49Ending, { id: 'cdc-week-49', render: week49Report }],
]);

export default function home(ctx) {
  const { site, states, national, weekEnding, provenance } = ctx;
  const weeklyReport = provenance.live ? weeklyReports.get(weekEnding) : undefined;
  // Local dated context remains visible through the holiday publication gap.
  const showNewJerseyUpdate = provenance.live && weekEnding >= newJerseyWeek50Ending && weekEnding <= '2026-12-26';
  const def = { ...national, model: presentationModel(national.model, { ...provenance, weekEnding }) };
  const stateOptions = states.map((s) => `<option value="${s.abbr}">${escapeHtml(s.name)}</option>`).join('');
  const mapEntries = states.map((s) => {
    const m = presentationModel(ctx.models.get(s.abbr).model, { ...provenance, weekEnding });
    return { abbr: s.abbr, name: s.name, slug: s.slug, level: m.level, label: m.label };
  });

  const body = `
  <article id="flutrack-home">
  <header class="hero" aria-labelledby="home-title">
    <div class="hero__bg" aria-hidden="true"${Number.isFinite(def.model.level) ? ` data-sev="${def.model.level}"` : ''}></div>
    <div class="container">
      <div class="hero__grid">
        <div class="hero__lead">
          <h1 class="hero__question" id="home-title">Respiratory activity by state</h1>
          ${aeoUpdatedLine(ctx)}
          <p class="lede hero__lede aeo-bluf"><strong>FluTrack (flufollower.com)</strong> turns public CDC data on influenza, RSV and COVID-19 into one respiratory index and trend for each state and DC. It combines emergency-department visits, acute respiratory illness ratings and wastewater. Each reading keeps its own CDC date. FluTrack is independent of the CDC and does not give medical advice.</p>
          ${ctx.dailyIngest ? dailyStamp(ctx.dailyIngest) : ''}
          <form class="picker hero__cta" id="state-picker" role="search" aria-label="Choose your area" action="/states/" toolname="lookup_state_cdc_respiratory_trend" tooldescription="Look up the latest FluTrack (flufollower.com) state or national CDC respiratory index level, directional trend, and influenza, RSV, and COVID-19 breakdown from public-domain CDC surveillance data.">
            <label for="state-select">State or national overview</label>
            <div class="hero__controls">
              <select class="select" id="state-select" name="state" data-default="${escapeHtml(def.state.abbr)}" toolparamdescription="Two-letter U.S. state or District of Columbia postal abbreviation (e.g., CA, NY, TX, DC) or US for the unweighted national rollup.">
                <option value="US">United States (overall)</option>
                ${stateOptions}
              </select>
              <button class="btn btn--primary" type="submit">View breakdown</button>
            </div>
            <button class="btn btn--ghost" type="button" id="geo-btn">${icon('map-pin')} Use my location</button>
          </form>
          <noscript><a class="btn btn--primary" href="/states/">Browse state reports</a></noscript>
        </div>
        <div class="home-readout">
          <div data-region="threat-card" data-week="${escapeHtml(weekEnding)}">
            ${threatCard(def.state, def.model, { weekEnding, provenance, signals: def.signals })}
          </div>
          <details class="hero__sources">
            <summary>Sources and coverage</summary>
            <div data-region="provenance-strip">${provenanceStrip(def.model.provenance || provenance, { model: def.model })}</div>
            <p>FluTrack calculates the U.S. index as an unweighted rollup of available state signals. Individual states and counties can have different trends. <a href="/methodology/">How the index works</a></p>
          </details>
        </div>
      </div>
      ${aeoHeaderAsides(ctx)}
    </div>
  </header>

  <nav class="home-sections" aria-label="In this report">
    <div class="container">
      <a href="#breakdown">By virus</a>
      ${ctx.dailyIngest ? '<a href="#hospital-admissions">Hospital admissions</a>' : ''}
      ${weeklyReport ? `<a href="#${weeklyReport.id}">CDC weekly update</a>` : ''}
      ${showNewJerseyUpdate ? '<a href="#new-jersey-covid-week-50">New Jersey update</a>' : ''}
      <a href="#state-map">State map</a>
      <a href="#check-area">County lookup</a>
      <a href="#cdc-respiratory-surveillance-signals-compared">Signals compared</a>
      <a href="#when-to-use-flutrack">When to use</a>
      <a href="#sources">Data sources</a>
    </div>
  </nav>

  ${adSlot('home-readout')}

  <section class="section home-breakdown" id="breakdown" data-aeo-interactive="true" tabindex="-1" aria-labelledby="breakdown-title">
    <div class="container">
      <div class="section-head section-rule">
        <h2 id="breakdown-title">Virus activity in <span data-region="state-name">the U.S.</span></h2>
      </div>
      <div data-region="pathogen-tiles">${pathogenTiles(def.model, { weekEnding, provenance })}</div>
      <div style="margin-top: var(--space-2xl)">
        <h2 style="font-size: var(--step-2)">Underlying signals</h2>
        <div data-region="signal-rows" style="margin-top: var(--space-md)">${signalRows(def.signals, { model: def.model, weekEnding, provenance })}</div>
      </div>
      <div class="trend-note">${trendDisclaimer()}</div>
    </div>
  </section>

  ${hospitalSection(ctx.dailyIngest)}

  ${weeklyReport ? `<section class="section section--tight" id="cdc-weekly-update" data-aeo-interactive="true" aria-labelledby="${weeklyReport.id}"><div class="container container--narrow prose">
    ${weeklyReport.render()}
  </div></section>` : ''}

  ${weeklyReport?.id === 'cdc-week-49' ? `<section class="section section--tight" id="cdc-covid-direction-update" aria-labelledby="cdc-covid-direction-dec-16"><div class="container container--narrow prose">
    ${week49CovidDirectionNote()}
  </div></section>` : ''}

  ${weeklyReport?.id === 'cdc-week-49' ? `<section class="section section--tight" id="san-mateo-covid-update" aria-labelledby="san-mateo-covid-week-49"><div class="container container--narrow prose">
    ${sanMateoWeek49Report()}
  </div></section>` : ''}

  ${showNewJerseyUpdate ? `<section class="section section--tight" id="new-jersey-covid-update" aria-labelledby="new-jersey-covid-week-50"><div class="container container--narrow prose">
    ${newJerseyWeek50Report()}
  </div></section>` : ''}

  ${showNewJerseyUpdate ? `<section class="section section--tight" id="cdc-national-dec29-update" aria-labelledby="cdc-national-update-dec-29"><div class="container container--narrow prose">
    ${nationalDec29Report()}
  </div></section>` : ''}

  <section class="section below-fold" id="state-map" data-aeo-interactive="true" style="background: var(--bg-elevated); border-block: 1px solid var(--border)">
    <div class="container">
      <div class="section-head section-rule">
        <h2>United States activity</h2>
      </div>
      ${epidemicTrendHomeLine(ctx.epidemicTrend)}
      <a class="skip-link" href="#after-state-map">Skip the state map</a>
      <div data-region="us-map">${usMap(mapEntries, { selected: '' })}</div>
      <div style="margin-top: var(--space-xl)">
        <a class="btn btn--secondary" id="after-state-map" href="/states/" data-region="state-link">Browse all state reports</a>
      </div>
    </div>
  </section>

  ${reportSection({ siteKey: site.turnstile?.siteKey, enabled: site.features?.report !== false })}

  <section class="section below-fold" id="how-to-read-the-index" data-aeo-interactive="true">
    <div class="container">
      <div class="section-head section-rule">
        <h2>How to read the index</h2>
      </div>
      <div class="editorial-columns">
        <div>
          <h3>What goes into a reading</h3>
          <p>FluTrack uses available emergency-department visits, Acute Respiratory Illness activity levels and wastewater measurements. The signals under each reading show which sources contributed.</p>
        </div>
        <div>
          <h3>What the trend measures</h3>
          <p>The index groups activity into five levels, from Minimal to Very High. The trend compares the latest observation with the mean of up to three prior observations of the same measure. <a href="/methodology/">See the method</a></p>
        </div>
        <div>
          <h3>Which date to use</h3>
          <p>The observation week tells you when activity was measured. Retrieval dates tell you when the feeds were downloaded. CDC’s separate COVID-19 model carries its own report and data-through dates when available.</p>
        </div>
      </div>
    </div>
  </section>

  ${signalsComparedSection()}

  ${whenToUseSection()}

  <section class="section below-fold" id="sources" data-aeo-interactive="true" style="background: var(--bg-elevated); border-block: 1px solid var(--border)">
    <div class="container">
      <div class="section-head section-rule">
        <h2>Data sources and availability</h2>
        <p class="text-secondary">Reporting periods and coverage vary by source. The underlying signals above list the inputs for your selected area.</p>
      </div>
      <div class="source-ledger">
        ${sourceCard('Emergency department visits', 'NSSP', 'The share of ER visits for respiratory illness (flu, RSV, COVID-19), by state.')}
        ${sourceCard('Wastewater viral activity', 'NWSS', "The CDC's wastewater index — an early indicator that can lead clinical cases by days.")}
        ${sourceCard('Laboratory test positivity — unavailable live', 'NREVSS', 'No live adapter is implemented. Positivity appears only in clearly labeled illustrative sample inputs.')}
        ${sourceCard('Acute Respiratory Illness level', 'NSSP ARI', "The CDC's categorical activity level, from Very Low to Very High.")}
      </div>
      <div class="callout" style="margin-top: var(--space-xl)">
        <p class="callout__title">${icon('shield-check')} Licensing note</p>
        <p class="text-secondary">FluTrack deliberately uses only public-domain CDC feeds. We exclude non-commercially licensed datasets (such as WastewaterSCAN, CC BY-NC 4.0) so this free, ad-supported utility stays fully within its rights. <a href="/data-sources/">More on our sources</a></p>
      </div>
    </div>
  </section>

  <section class="section below-fold" id="find-your-state" data-aeo-interactive="true">
    <div class="container">
      <div class="section-head section-rule">
        <h2>Find your state</h2>
      </div>
      <div class="state-index">
        ${ctx.states.slice(0, 12).map((s) => ctx.render.stateChip(s, ctx.models.get(s.abbr).model)).join('')}
      </div>
      <div style="margin-top: var(--space-xl)"><a class="btn btn--secondary" href="/states/">See the respiratory activity map</a></div>
    </div>
  </section>

  ${syncedFaqSection({ id: 'flutrack-faq' })}
  </article>
  ${adSlot('home-footer')}
  `;

  return {
    title: '',
    description: site.description,
    path: '/',
    mdAlternate: '/index.md',
    body,
    scripts: ['/assets/js/app.js', '/assets/js/map-keyboard.js', '/assets/js/report-boot.js'],
    jsonld: [websiteLd(), organizationLd(), datasetLd(), webApplicationLd(), faqLd(HOME_FAQS)],
  };
}

function sourceCard(title, badge, desc) {
  return `<div class="source-card"><span class="source-card__badge">${escapeHtml(badge)} <span aria-hidden="true">/</span> Public Domain</span><h3>${escapeHtml(title)}</h3><p class="text-secondary">${escapeHtml(desc)}</p></div>`;
}

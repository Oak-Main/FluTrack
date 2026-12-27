import { readFileSync } from 'node:fs';
import { escapeHtml, formatDate } from '../../src/scripts/util.js';
import { threatCard, pathogenTiles, signalRows, levelToken, trendChip } from '../../src/scripts/render.js';
import { trendDisclaimer, breadcrumbs, adSlot, seasonKitModule } from '../lib/partials.mjs';
import { breadcrumbLd, statePageLd, faqLd, organizationLd, datasetLd } from '../lib/seo.mjs';
import { metros } from './metro.mjs';
import { takeawaysBlock } from '../../src/scripts/takeaways.js';
import { stateIntro, weekInBrief, stateFaqs, stateDescription, sourceEvidence } from '../../src/scripts/state-narrative.js';
import { presentationModel } from '../../src/scripts/reading-provenance.js';
import { epidemicTrendBlock } from '../lib/epidemic-trend-render.mjs';
import { stateAdmissionsSection } from '../lib/daily-ingest.mjs';
import { coloradoWeek50Report } from '../lib/week-50-local-report.mjs';
import {
  aeoUpdatedLine,
  aeoHeaderAsides,
  signalsComparedSection,
  whenToUseSection,
} from '../lib/aeo.mjs';

// Only the pages listed here are compiled into a Markdown copy.
const { pages: COPIED_PAGES } = JSON.parse(readFileSync(new URL('../../aeo.config.json', import.meta.url), 'utf8'));

/** Build a per-state report without changing its data or URL contract. */
export function statePage(ctx, state) {
  const { site, provenance } = ctx;
  const entry = ctx.models.get(state.abbr);
  const model = presentationModel(entry.model, provenance);
  const signals = entry.signals;
  const weekEnding = signals.weekEnding || ctx.weekEnding;
  const covidWastewater = signals.pathogens?.covid?.provenance?.metrics?.wastewater;
  const showOhioWastewaterNote = state.abbr === 'OH' && provenance?.live
    && covidWastewater?.status === 'available'
    && covidWastewater.observationPeriod?.weekEnding === '2026-11-28';
  // The page week limits the editorial display. MDH supplies the case dates below.
  const showMinnesotaCaseNote = state.abbr === 'MN' && provenance?.live && weekEnding === '2026-12-05';
  const showColoradoWeek50 = state.abbr === 'CO' && provenance?.live
    && weekEnding >= '2026-12-19' && weekEnding <= '2026-12-26';
  const description = stateDescription(state, model, signals, weekEnding, provenance);
  const crumbs = [
    { name: 'Home', path: '/' },
    { name: 'States', path: '/states/' },
    { name: state.name, path: `/state/${state.slug}/` },
  ];
  const faqs = stateFaqs(state, model, signals, weekEnding, provenance);
  const others = neighborsFor(ctx, state);
  // Every other state in the HHS region (neighborsFor caps its list at six).
  const peers = ctx.states
    .filter((s) => s.hhsRegion === state.hhsRegion && s.abbr !== state.abbr)
    .map((s) => ({ name: s.name, level: ctx.models.get(s.abbr)?.model.level, provenance: ctx.models.get(s.abbr)?.model.provenance, weekEnding: ctx.models.get(s.abbr)?.signals.weekEnding }));

  const body = `
  <div class="status-strip" data-sticky-status aria-label="${escapeHtml(state.name)} report status">
    <span class="status-strip__state">${escapeHtml(state.name)}</span>
    <span class="status-strip__level" data-region="sticky-level" ${Number.isFinite(model.level) ? `data-sev="${model.level}"` : ''}>${levelToken(model.level, model.label)}</span>
    <span data-region="sticky-trend">${trendChip(model.trend, { provenance })}</span>
  </div>
  <article id="state-${escapeHtml(state.slug)}">
  <header class="section section--tight state-masthead" data-state-masthead>
    <div class="container state-masthead__grid">
      <div class="state-masthead__title">
      ${breadcrumbs(crumbs)}
      <h1>${escapeHtml(stateHeading(state))}</h1>
      </div>
      <div class="state-masthead__reading" data-region="threat-card" data-state="${escapeHtml(state.abbr)}" data-week="${escapeHtml(weekEnding)}">
        ${threatCard(state, model, { weekEnding, provenance })}
      </div>
      <div class="state-masthead__about">
      ${aeoUpdatedLine(ctx)}
      <p class="lede aeo-bluf" style="margin-top: var(--space-sm); max-width: 48rem"><strong>FluTrack (flufollower.com)</strong> summarizes dated public-domain CDC respiratory surveillance for ${escapeHtml(state.name)} across influenza, RSV, and COVID-19 using NSSP emergency-department visits, NSSP Acute Respiratory Illness ratings, and NWSS wastewater viral activity. Individual readings retain their source observation dates and reflect a 1-to-2 week public reporting lag. FluTrack is independent of the CDC and does not provide medical advice.</p>
      <p class="text-secondary" data-region="state-intro" style="margin-top: var(--space-md); max-width: 48rem">${escapeHtml(stateIntro(state, others, model, signals, provenance))}</p>
      </div>
    </div>
    <div class="container state-masthead__viruses">
      <div class="section-head section-rule">
        <h2>By virus</h2>
        <p class="text-secondary">Separate pathogen indices for the dated observations in ${escapeHtml(state.name)}. Missing readings do not mean no illness.</p>
      </div>
      <div data-region="pathogen-tiles">${pathogenTiles(model, { weekEnding, provenance })}</div>
      ${aeoHeaderAsides(ctx, { stateName: state.name })}
    </div>
  </header>

  <div class="section" style="padding-top: var(--space-xl)">
    <div class="container">
      <div class="state-layout">
        <div class="stack" style="--flow: var(--space-2xl)">
          ${weekInBrief(state, model, weekEnding, provenance)}
          ${trendDisclaimer()}
          <div data-region="takeaways">${takeawaysBlock(state, model, signals, { live: Boolean(provenance?.live), provenance, peers, weekEnding })}</div>
          ${showOhioWastewaterNote ? ohioWastewaterNote() : ''}
          ${showMinnesotaCaseNote ? minnesotaCaseNote() : ''}
          ${showColoradoWeek50 ? `<section class="stack" style="--flow: var(--space-sm)" id="colorado-covid-update" aria-labelledby="colorado-covid-week-50">
            ${coloradoWeek50Report()}
          </section>` : ''}
          ${epidemicTrendBlock({ state, plan: ctx.epidemicTrend, signals, model, provenance })}
          ${stateAdmissionsSection(ctx.dailyIngest, state)}
          ${adSlot('state-by-virus')}
          <div>
            <div class="section-head section-rule"><h2 style="font-size: var(--step-2)">What the data shows</h2></div>
            <div data-region="signal-rows">${signalRows(signals, { model, weekEnding, provenance })}</div>
            <div data-region="source-evidence">${sourceEvidence(signals, model, provenance)}</div>
          </div>
          ${adSlot('state-signals')}
          <div>
            <div class="section-head section-rule"><h2 style="font-size: var(--step-2)">HHS regional states</h2></div>
            <div class="comparison-strip" data-region="neighbor-states">${others.map((s) => ctx.render.stateChip(s, ctx.models.get(s.abbr).model)).join('')}</div>
          </div>
          ${seasonKitModule()}
        </div>

        <aside class="state-rail" aria-label="More about ${escapeHtml(state.name)}">
          <div class="card">
            <h2 style="font-size: var(--step-1)">At a glance</h2>
            <dl class="stack" style="--flow: var(--space-sm); margin-top: var(--space-sm)">
              <div class="between"><dt class="text-secondary">Combined respiratory index</dt><dd data-region="glance-level"><strong>${escapeHtml(model.label)}</strong></dd></div>
              <div class="between"><dt class="text-secondary">Trend</dt><dd data-region="glance-trend">${trendChip(model.trend, { provenance })}</dd></div>
              <div class="between"><dt class="text-secondary">Observation week ending</dt><dd data-region="glance-week">${escapeHtml(formatDate(weekEnding))}</dd></div>
            </dl>
          </div>
          <div class="card">
            <h2 style="font-size: var(--step-1)">US respiratory map</h2>
            <p class="text-secondary" style="margin: var(--space-2xs) 0 var(--space-md)">Compare the dated observations for ${escapeHtml(state.name)} with other states; availability and periods can differ.</p>
            <a class="btn btn--block" href="/states/">Open the respiratory map</a>
          </div>
          ${metrosFor(state).map((m) => `<div class="card">
            <h2 style="font-size: var(--step-1)">What's going around in ${escapeHtml(m.titleName || m.name)}</h2>
            <p class="text-secondary" style="margin: var(--space-2xs) 0 var(--space-md)">${escapeHtml(state.name)}-level context for ${escapeHtml(m.name)}; not independently measured city activity.</p>
            <a class="btn btn--block" href="/metro/${m.slug}/">Open the ${escapeHtml(m.name)} page</a>
          </div>`).join('')}
        </aside>
      </div>
    </div>
  </div>

  ${signalsComparedSection({ compact: true })}

  ${whenToUseSection({ compact: true })}

  <section class="section below-fold" id="state-common-questions" data-aeo-interactive="true" style="background: var(--bg-elevated); border-block: 1px solid var(--border)">
    <div class="container container--narrow">
      <h2 style="font-size: var(--step-2)">${escapeHtml(state.name)}: common questions</h2>
      <div data-region="state-faqs" style="margin-top: var(--space-md)">${faqs.map((f) => `<details class="faq-item"><summary>${escapeHtml(f.q)}</summary><div class="faq-item__body">${f.a}</div></details>`).join('')}</div>
    </div>
  </section>
  </article>
  `;

  return {
    title: stateHeading(state),
    description,
    path: `/state/${state.slug}/`,
    mdAlternate: COPIED_PAGES.some((page) => page.path === `/state/${state.slug}/`) ? `/state/${state.slug}.md` : null,
    body,
    scripts: ['/assets/js/app.js', '/assets/js/sticky-status.js'],
    ogType: 'article',
    // No per-page ogImage: layout.mjs falls back to /assets/og-default.png.
    // The per-state card is an SVG, and no major social or chat consumer renders
    // SVG in a link preview — so pointing at it produced a BLANK card on every
    // share, while the page still declared og:image:width 1200 / height 630.
    // A rasterised per-state PNG is not the fix either: the card encodes a
    // threat reading that changes weekly, so a committed PNG would freeze it and
    // start contradicting the page. A dataless brand card is correct until the
    // cards are generated per request.
    jsonld: [
      breadcrumbLd(crumbs),
      {
        ...statePageLd(state, weekEnding, { provenance: { ...provenance, ...model.provenance }, description, available: Number.isFinite(model.level) }),
        description,
        publisher: organizationLd(),
        mainEntity: datasetLd(),
      },
      faqLd(faqs.map((f) => ({ q: f.q, a: stripTags(f.a) }))),
    ],
  };
}

/**
 * Says "flu" the way people search for it, and names all three viruses, since
 * the level on the page combines them. It never calls that level a flu level.
 */
export function stateHeading(state) {
  return `Flu in ${state.abbr === 'DC' ? 'the ' : ''}${state.name}: flu, COVID-19 and RSV activity`;
}

function ohioWastewaterNote() {
  return `<section id="ohio-covid-wastewater" data-aeo-interactive="true" aria-labelledby="ohio-covid-wastewater-title">
    <div class="section-head section-rule">
      <h2 id="ohio-covid-wastewater-title" style="font-size: var(--step-2)">Ohio COVID-19 wastewater rose in late November</h2>
    </div>
    <div class="stack" style="--flow: var(--space-sm)">
      <p>Ohio's COVID-19 wastewater activity moved from <strong>Low</strong> in the week ending <time datetime="2026-11-21">Nov. 21</time> to <strong>Moderate</strong> in the week ending <time datetime="2026-11-28">Nov. 28</time>. In CDC's <time datetime="2026-12-04">Dec. 4, 2026</time> release, the median among sites eligible for FluTrack rose from <strong>3.59</strong> (55 reporting sites) to <strong>6.79</strong> (50 reporting sites). The index measures viral activity in sewage. <a href="https://data.cdc.gov/d/atcp-73re">CDC sampling-site data</a> · <a href="https://www.cdc.gov/wastewater/respiratory-viruses/state.html">CDC activity levels</a> · <a href="/data-sources/">FluTrack data sources</a>.</p>
      <p>In an Axios report on <time datetime="2026-12-09">Dec. 9</time>, Hamilton County Public Health's medical director described a local increase in COVID-19 wastewater activity. The report left the sample dates and size of the increase unspecified. <a href="https://www.axios.com/local/cincinnati/2026/12/09/covid-flu-holiday-surge-perijove-variant">Axios Cincinnati</a>.</p>
    </div>
  </section>`;
}

function minnesotaCaseNote() {
  return `<section id="minnesota-covid-cases" data-aeo-interactive="true" aria-labelledby="minnesota-covid-cases-title">
    <div class="section-head section-rule">
      <h2 id="minnesota-covid-cases-title" style="font-size: var(--step-2)">Minnesota’s reported COVID-19 case rate</h2>
    </div>
    <div class="stack" style="--flow: var(--space-sm)">
      <p>The Minnesota Department of Health’s <time datetime="2026-12-10">Dec. 10, 2026</time> update reported <strong>18.86 cases per 100,000 residents</strong> for <time datetime="2026-11-25">Nov. 25</time> through <time datetime="2026-12-01">Dec. 1</time>.<sup><a href="#minnesota-covid-cases-note" aria-label="Note on the Nov. 18–24 comparison">*</a></sup> The rate reflects results from people who sought in-person testing. Changes in testing behavior can affect the reported rate. <a href="https://www.health.state.mn.us/diseases/coronavirus/stats/case.html">Minnesota Department of Health case data</a></p>
      <p id="minnesota-covid-cases-note" class="text-secondary"><small>* A comparison with Nov. 18–24 awaits independent verification of that week’s rate.</small></p>
    </div>
  </section>`;
}

function neighborsFor(ctx, state) { return ctx.states.filter((s) => s.hhsRegion === state.hhsRegion && s.abbr !== state.abbr).slice(0, 6); }
function metrosFor(state) { return metros.filter((m) => m.stateAbbr === state.abbr); }
function stripTags(html) { return String(html).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(); }

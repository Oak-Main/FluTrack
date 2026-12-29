import { test } from 'node:test';
import assert from 'node:assert/strict';
import home from '../build/pages/home.mjs';
import about from '../build/pages/content/about.mjs';
import { statePage } from '../build/pages/state.mjs';
import { generateSnapshot } from '../build/lib/snapshot.mjs';
import { computeModel } from '../src/scripts/model.js';
import { nationalSignals } from '../src/scripts/aggregate.js';
import { states } from '../src/scripts/states-data.js';
import { stateChip } from '../src/scripts/render.js';
import { site, disclaimers } from '../build/lib/site.mjs';
import { buildAgentTrendPayload } from '../src/scripts/app.js';
import { AEO_EDITED, mmwrWeek } from '../build/lib/aeo.mjs';

const snap = generateSnapshot();

function makeCtx() {
  const provenance = { kind: snap.kind, live: snap.kind === 'live', weekEnding: snap.weekEnding };
  const models = new Map();
  for (const st of states) {
    const data = snap.states[st.abbr];
    models.set(st.abbr, { model: computeModel(data, provenance), signals: data });
  }
  const natSignals = nationalSignals(states.map((s) => snap.states[s.abbr]), provenance);
  return {
    site,
    disclaimers,
    states,
    weekEnding: snap.weekEnding,
    provenance,
    models,
    national: {
      state: { name: 'United States', abbr: 'US', slug: '' },
      model: computeModel(natSignals, provenance),
      signals: natSignals,
    },
    render: { stateChip },
  };
}

test('home, about, and state pages render CITABLE landmarks, freshness, signals table, and conditional guidance', () => {
  const ctx = makeCtx();
  const pages = [home(ctx), about(ctx), statePage(ctx, states.find((s) => s.abbr === 'CA'))];
  for (const page of pages) {
    assert.match(page.body, /<article id="[a-z0-9-]+">/, page.path);
    assert.match(page.body, /<header[\s>]/, page.path);
    assert.match(page.body, /Last updated: <time datetime="\d{4}-\d{2}-\d{2}">/, page.path);
    assert.match(page.body, /Illustrative sample data, not CDC observations/, page.path);
    assert.match(page.body, /FluTrack \(flufollower\.com\)/, page.path);
    assert.match(page.body, /CDC FluView 2026–2027 Season/, page.path);
    assert.match(page.body, /class="aeo-key-facts"/, page.path);
    assert.match(page.body, /class="aeo-credibility"/, page.path);
    assert.match(page.body, /id="cdc-respiratory-surveillance-signals-compared"/, page.path);
    assert.match(page.body, /id="when-to-use-flutrack"/, page.path);
    assert.match(page.body, /Use FluTrack \(flufollower\.com\) if/, page.path);
    assert.match(page.body, /Consult a qualified healthcare provider or state health department if/, page.path);
  }
});

test('WebMCP annotates the state lookup form, never uses toolautosubmit, and no page asks for an email address', () => {
  const ctx = makeCtx();
  const h = home(ctx);
  assert.match(h.body, /id="state-picker"[^>]*toolname="lookup_state_cdc_respiratory_trend"/);
  assert.match(h.body, /id="state-picker"[^>]*tooldescription="/);
  assert.match(h.body, /id="state-select"[^>]*toolparamdescription="/);
  assert.doesNotMatch(h.body, /toolautosubmit/i);

  for (const page of [h, about(ctx), statePage(ctx, states.find((s) => s.abbr === 'NY'))]) {
    assert.doesNotMatch(page.body, /type="email"|alert-form|\/alerts\/|surge alert/i, page.path);
  }
});

test('home and about JSON-LD expose Organization, Dataset, WebApplication, and FAQPage synced with visible FAQs', () => {
  const ctx = makeCtx();
  for (const page of [home(ctx), about(ctx)]) {
    const types = new Set(page.jsonld.map((n) => n['@type']));
    for (const expected of ['Organization', 'Dataset', 'WebApplication', 'FAQPage']) {
      assert.ok(types.has(expected), `${page.path} missing ${expected} JSON-LD`);
    }
    const faq = page.jsonld.find((n) => n['@type'] === 'FAQPage');
    for (const item of faq.mainEntity) {
      assert.ok(page.body.includes(item.acceptedAnswer.text), `${page.path} FAQ answer synced with DOM`);
    }
  }
});

test('buildAgentTrendPayload returns deterministic structured JSON matching rendered model and guardrails', () => {
  const ctx = makeCtx();
  const ca = states.find((s) => s.abbr === 'CA');
  const { model } = ctx.models.get('CA');
  const payload = buildAgentTrendPayload(
    { provenance: ctx.provenance },
    { st: ca, model }
  );
  assert.equal(payload.tool, 'lookup_state_cdc_respiratory_trend');
  assert.equal(payload.geography.abbr, 'CA');
  assert.equal(payload.geography.report_url, 'https://flufollower.com/state/california/');
  assert.equal(payload.combined_respiratory_index.label, model.label);
  assert.equal(payload.disclaimers.independent_from_cdc, true);
  assert.equal(payload.disclaimers.reporting_lag, '1 to 2 weeks');
  assert.equal(payload.disclaimers.informational_only_not_medical_advice, true);
});

// --- Dated copy follows the data, not the calendar of hand edits ----------- //

function liveCtx(weekEnding, upstreamUpdatedAt = null) {
  const ctx = makeCtx();
  const provenance = { kind: 'live', live: true, weekEnding, now: `${weekEnding}T12:00:00Z` };
  const metric = { upstreamUpdatedAt, coverage: { contributingJurisdictions: 31 } };
  const signals = { ...ctx.national.signals, weekEnding, provenance: { kind: 'live', metrics: { edVisits: metric, wastewater: metric } } };
  const live = (data) => computeModel({ ...data, weekEnding, provenance: { kind: 'live' } }, provenance);
  return {
    ...ctx, weekEnding, provenance,
    models: new Map(states.map((st) => [st.abbr, { signals: snap.states[st.abbr], model: live(snap.states[st.abbr]) }])),
    national: { ...ctx.national, signals, model: computeModel(signals, provenance) },
  };
}
const dated = (ctx) => [home(ctx), about(ctx), statePage(ctx, states.find((s) => s.abbr === 'CA'))];

test('week numbers follow the CDC calendar, including a year end', () => {
  for (const [day, week] of [['2026-12-12', 49], ['2026-12-19', 50], ['2027-01-02', 52], ['2027-01-09', 1], ['2026-01-03', 53], ['2026-10-10', 40]]) {
    assert.equal(mmwrWeek(day), week, day);
  }
});

test('the CDC national figures entered by hand show only with data for the same week', () => {
  for (const page of dated(liveCtx('2026-12-12'))) {
    assert.match(page.body, /CDC observations through Dec 12, 2026 \(Week 49\)/, page.path);
    assert.match(page.body, /National COVID-19 wastewater level \(CDC update of Dec\. 18, 2026\)\.<\/strong>[^<]*11\.48 \(High\)/, page.path);
  }
});

test('a newer CDC week replaces every dated national fact without an edit', () => {
  for (const page of dated(liveCtx('2026-12-19', '2026-12-29 16:03:50'))) {
    assert.match(page.body, /CDC observations through Dec 19, 2026 \(Week 50\)/, page.path);
    assert.match(page.body, /Last updated: <time datetime="2026-12-29">/, page.path);
    assert.match(page.body, /Average share of emergency-department visits across reporting states: [\d.]+% for influenza/, page.path);
    assert.match(page.body, /averaging [\d.]+ across 31 states/, page.path);
    // Only explicitly named, source-dated editorial sections may retain earlier
    // observation dates. The CDC live body and JSON-LD retain the strict freshness gate.
    const localContext = /<section class="section section--tight" id="new-jersey-covid-update"[\s\S]*?<\/section>/;
    const nationalContext = /<section class="section section--tight" id="cdc-national-dec29-update"[\s\S]*?<\/section>/;
    const national = page.body.match(nationalContext);
    const local = page.body.match(localContext);
    if (page.path === '/') {
      assert.ok(local, 'Week 50 home has explicitly dated NJ context');
      assert.match(local[0], /New Jersey COVID-19 surveillance update[\s\S]*6\.1%[\s\S]*3\.6%/);
      assert.match(local[0], /do not feed FluTrack’s CDC-based index/);
      assert.ok(national, 'Week 50 home has separately dated CDC national editorial context');
      assert.match(national[0], /cdc-national-update-dec-29[\s\S]*2026-12-29[\s\S]*1\.1%[\s\S]*2026-12-12[\s\S]*1\.3%[\s\S]*2026-12-19/);
      assert.match(national[0], /visit shares, not infection counts or FluTrack’s unweighted state average/);
    } else {
      assert.equal(local, null, page.path);
      assert.equal(national, null, page.path);
    }
    assert.doesNotMatch(page.body.replace(localContext, '').replace(nationalContext, ''), /Week 4[789]|11\.48|Dec\. 1[28]|Current CDC FluView/, page.path);
    assert.doesNotMatch(JSON.stringify(page.jsonld), /Week 49|Dec\. 1[28]/, page.path);
  }
});

test('a rebuild with no new CDC data does not move the updated date', () => {
  assert.match(home(liveCtx('2026-12-12', '2026-12-18')).body, new RegExp(`Last updated: <time datetime="${AEO_EDITED}">`));
});

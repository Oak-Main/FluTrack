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
    const updated = '2026-12-22';
    assert.ok(page.body.includes(`Last updated: <time datetime="${updated}">${updated}</time>`), page.path);
    assert.match(page.body, /Current national FluView report \(Week 49, observations through Dec\. 12, 2026, published Dec\. 18, 2026\)/, page.path);
    assert.match(page.body, /FluTrack \(flufollower\.com\)/, page.path);
    assert.match(page.body, /CDC FluView 2026–2027 Season/, page.path);
    assert.match(page.body, /class="aeo-key-facts"/, page.path);
    assert.match(page.body, /Key facts \(current CDC FluView Week 49 and historical context\)/, page.path);
    assert.match(page.body, /National COVID-19 wastewater level \(CDC update of Dec\. 18, 2026\)\.<\/strong>[^<]*11\.48 \(High\) for Week 49 ending Dec\. 12[^<]*11\.35 \(High\) for Week 48 ending Dec\. 5, revised from the 11\.17/, page.path);
    assert.match(page.body, /class="aeo-credibility"/, page.path);
    assert.match(page.body, /id="cdc-respiratory-surveillance-signals-compared"/, page.path);
    assert.match(page.body, /id="when-to-use-flutrack"/, page.path);
    assert.match(page.body, /Use FluTrack \(flufollower\.com\) if/, page.path);
    assert.match(page.body, /Consult a qualified healthcare provider or state health department if/, page.path);
  }
});

test('WebMCP annotates only the non-PII state lookup form, never email signup forms, and never uses toolautosubmit', () => {
  const ctx = makeCtx();
  const h = home(ctx);
  assert.match(h.body, /id="state-picker"[^>]*toolname="lookup_state_cdc_respiratory_trend"/);
  assert.match(h.body, /id="state-picker"[^>]*tooldescription="/);
  assert.match(h.body, /id="state-select"[^>]*toolparamdescription="/);
  assert.doesNotMatch(h.body, /toolautosubmit/i);

  for (const page of [h, about(ctx), statePage(ctx, states.find((s) => s.abbr === 'NY'))]) {
    const alertForm = page.body.match(/<form[^>]*id="alert-form"[\s\S]*?<\/form>/)?.[0] || '';
    assert.ok(alertForm, `expected alert form on ${page.path}`);
    assert.doesNotMatch(alertForm, /toolname|tooldescription|toolparamdescription|toolautosubmit/i);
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

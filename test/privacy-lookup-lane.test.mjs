import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { onRequestGet as area } from '../functions/api/area.js';
import { onRequestPost as report } from '../functions/api/report.js';
import { PAGE_HEADERS } from '../src/server/page.js';
import { disableGa4, ga4Vendor } from '../src/scripts/analytics.js';
import { site, disclaimers, processors, privacyEmail, seasonKit } from '../build/lib/site.mjs';
import home from '../build/pages/home.mjs';
import privacy from '../build/pages/content/privacy.mjs';
import consumerHealthDataPrivacy from '../build/pages/content/consumer-health-data-privacy.mjs';
import vendors from '../build/pages/content/vendors.mjs';
import consent from '../build/pages/content/consent.mjs';
import { states } from '../src/scripts/states-data.js';
import { computeModel } from '../src/scripts/model.js';
import { stateChip } from '../src/scripts/render.js';
import { d1, kv, assets, cdcFetch } from './helpers/cloudflare.mjs';

const ORIGIN = 'https://flufollower.com';
const US_CF = { country: 'US', regionCode: 'CA', postalCode: '92101', asn: 7922 };

let env;
let realFetch;

beforeEach((t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-09T18:00:00Z') });
  env = { DB: d1(), OFFICIAL_CACHE: kv(), ASSETS: assets(), FEATURE_REPORT: 'true' };
  realFetch = globalThis.fetch;
  globalThis.fetch = cdcFetch();
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

function getAreaReq(path, { cf = US_CF, headers = {} } = {}) {
  const req = new Request(`${ORIGIN}${path}`, { headers });
  Object.defineProperty(req, 'cf', { value: cf });
  return area({ request: req, env, waitUntil() {} });
}

function plain(html) {
  return String(html)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildPageCtx() {
  const weekEnding = '2026-12-19';
  const provenance = {
    kind: 'live',
    live: true,
    weekEnding,
    now: '2026-12-28T12:00:00Z',
    sources: ['NSSP Emergency Department Visits', 'Acute Respiratory Illness (ARI) Activity Level'],
  };
  const signals = {
    weekEnding,
    ariLevel: 1,
    edCombinedSeries: [1.0, 1.1, 1.2, 1.4],
    wastewaterSeries: [],
    positivityCombined: null,
    provenance,
    pathogens: {
      influenza: { edPercentSeries: [0.3, 0.3, 0.4, 0.5], wastewaterSeries: [], positivitySeries: [] },
      covid: { edPercentSeries: [0.4, 0.4, 0.4, 0.5], wastewaterSeries: [], positivitySeries: [] },
      rsv: { edPercentSeries: [0.3, 0.4, 0.4, 0.4], wastewaterSeries: [], positivitySeries: [] },
    },
  };
  const model = computeModel(signals, provenance);
  return {
    site,
    disclaimers,
    states,
    weekEnding,
    provenance,
    models: new Map(states.map((s) => [s.abbr, { model, signals }])),
    national: { state: { name: 'United States', abbr: 'US', slug: '' }, model, signals },
    render: { stateChip },
  };
}

// --- 1. Native GET /api/area cache, referrer, robots, and payload matrix ---- //

test('GET /api/area cache/referrer/noindex matrix holds across explicit ZIP, blank, whitespace, ZIP+4, HTML, and errors', async () => {
  // Explicit 5-digit synthetic ZIP (JSON) -> public cacheable, noindex, no-referrer, Vary: Accept
  const explicitJson = await getAreaReq('/api/area?zip=94612', { headers: { Accept: 'application/json' } });
  assert.equal(explicitJson.status, 200);
  assert.equal(explicitJson.headers.get('cache-control'), 'public, max-age=900');
  assert.equal(explicitJson.headers.get('vary'), 'Accept');
  assert.equal(explicitJson.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(explicitJson.headers.get('x-robots-tag'), 'noindex');
  assert.equal(explicitJson.headers.get('x-content-type-options'), 'nosniff');
  const explicitPayload = await explicitJson.json();
  assert.equal(explicitPayload.location.source, 'zip');
  assert.equal(explicitPayload.location.county_fips, '06001');
  assert.doesNotMatch(JSON.stringify(explicitPayload), /94612/, '5-digit ZIP is never echoed in payload');

  // Blank query param (?zip=, as sent by native HTML GET form) -> IP-derived, private cache
  const emptyParamJson = await getAreaReq('/api/area?zip=', { headers: { Accept: 'application/json' } });
  assert.equal(emptyParamJson.status, 200);
  assert.equal(emptyParamJson.headers.get('cache-control'), 'private, max-age=900');
  assert.equal(emptyParamJson.headers.get('vary'), 'Accept');
  assert.equal(emptyParamJson.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(emptyParamJson.headers.get('x-robots-tag'), 'noindex');
  assert.equal((await emptyParamJson.json()).location.source, 'ip');

  // Whitespace-only query param (?zip=%20%20) -> falls back to IP, MUST stay private (never public)
  const spaceZipJson = await getAreaReq('/api/area?zip=%20%20', { headers: { Accept: 'application/json' } });
  assert.equal(spaceZipJson.status, 200);
  assert.equal(spaceZipJson.headers.get('cache-control'), 'private, max-age=900');
  assert.equal((await spaceZipJson.json()).location.source, 'ip');

  // 9-digit household ZIP+4 (?zip=94612-1234) -> resolves county, but private cache so ZIP+4 URL is never shared
  const plusFourJson = await getAreaReq('/api/area?zip=94612-1234', { headers: { Accept: 'application/json' } });
  assert.equal(plusFourJson.status, 200);
  assert.equal(plusFourJson.headers.get('cache-control'), 'private, max-age=900');
  assert.equal((await plusFourJson.json()).location.county_fips, '06001');

  // Explicit ZIP HTML (no-JS path) -> private cache, script-src 'none', no-referrer, noindex, Vary: Accept
  const explicitHtmlRes = await getAreaReq('/api/area?zip=94612', { headers: { Accept: 'text/html' } });
  assert.equal(explicitHtmlRes.status, 200);
  assert.equal(explicitHtmlRes.headers.get('cache-control'), 'private, max-age=900');
  assert.equal(explicitHtmlRes.headers.get('vary'), 'Accept');
  assert.equal(explicitHtmlRes.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(explicitHtmlRes.headers.get('x-robots-tag'), 'noindex');
  assert.match(explicitHtmlRes.headers.get('content-security-policy'), /script-src 'none'/);
  const explicitHtml = await explicitHtmlRes.text();
  assert.match(explicitHtml, /<meta name="robots" content="noindex">/);
  assert.match(explicitHtml, /Location from the ZIP code you entered\./);
  assert.match(explicitHtml, /rel="noopener noreferrer">CDC: flu symptoms<\/a>/);
  assert.doesNotMatch(explicitHtml, /<script/i);

  // Blank ZIP HTML (no-JS path ?zip=) -> private cache, approximate provenance copy
  const blankHtmlRes = await getAreaReq('/api/area?zip=', { headers: { Accept: 'text/html' } });
  assert.equal(blankHtmlRes.status, 200);
  assert.equal(blankHtmlRes.headers.get('cache-control'), 'private, max-age=900');
  assert.equal(blankHtmlRes.headers.get('vary'), 'Accept');
  assert.equal(blankHtmlRes.headers.get('referrer-policy'), 'no-referrer');
  assert.match(await blankHtmlRes.text(), /Location approximate, from your internet connection\./);

  // Invalid / unknown / non-US / unknown-IP errors -> no-store, noindex, no-referrer, Vary: Accept
  for (const [path, cf, accept, expectedStatus] of [
    ['/api/area?zip=12', US_CF, 'application/json', 422],
    ['/api/area?zip=12', US_CF, 'text/html', 422],
    ['/api/area?zip=abcde', US_CF, 'application/json', 422],
    ['/api/area?zip=00000', US_CF, 'application/json', 404],
    ['/api/area?zip=00000', US_CF, 'text/html', 404],
    ['/api/area', { country: 'CA' }, 'application/json', 403],
    ['/api/area', { country: 'US' }, 'application/json', 422],
  ]) {
    const errRes = await getAreaReq(path, { cf, headers: { Accept: accept } });
    assert.equal(errRes.status, expectedStatus, `${path} (${accept})`);
    assert.equal(errRes.headers.get('cache-control'), 'no-store', `${path} cache-control`);
    assert.equal(errRes.headers.get('vary'), 'Accept', `${path} vary`);
    assert.equal(errRes.headers.get('referrer-policy'), 'no-referrer', `${path} referrer-policy`);
    assert.equal(errRes.headers.get('x-robots-tag'), 'noindex', `${path} x-robots-tag`);
  }

  // Zero visitor lookup rows or symptom rows written across all lookups
  assert.equal(env.DB.q('SELECT * FROM reports').length, 0);
  assert.equal(env.DB.q('SELECT * FROM report_aggregates_daily').length, 0);
  for (const key of env.OFFICIAL_CACHE.store.keys()) {
    assert.match(key, /^official:(?:state|county):/, `KV holds only public CDC state/county docs, saw ${key}`);
  }
  assert.equal(PAGE_HEADERS['Referrer-Policy'], 'no-referrer');
});

test('dormant POST /api/report fails closed (503) without TURNSTILE_SECRET and writes zero records', async () => {
  const req = new Request(`${ORIGIN}/api/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', origin: ORIGIN, 'cf-connecting-ip': '203.0.113.9' },
    body: JSON.stringify({ feeling: 'fine', consent: true, zip: '94612', 'cf-turnstile-response': 'any' }),
  });
  Object.defineProperty(req, 'cf', { value: US_CF });
  const res = await report({ request: req, env, waitUntil() {} });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, 'not_configured');
  assert.equal(env.DB.q('SELECT * FROM reports').length, 0);
  assert.equal(env.OFFICIAL_CACHE.store.size, 0, 'no salt or rate-limit hash created when dormant');
});

// --- 2. Client JS widget: no silent opt-in on init/focus, clean submit ----- //

function makeWidgetDom({ withReportForm = false } = {}) {
  const listeners = new Map();
  const statusEl = { textContent: '', dataset: {} };
  const confirmBox = { hidden: true, querySelector: () => ({ textContent: '' }) };
  const confirmYes = { addEventListener() {} };
  const confirmChange = { addEventListener() {} };
  const zipInput = { value: '', focusCalled: 0, focus() { this.focusCalled += 1; } };
  const resultCardEl = { setAttribute() {}, focus() {} };
  const resultOut = {
    innerHTML: '',
    scrollIntoView() {},
    querySelector(sel) {
      if (sel === '.result') return resultCardEl;
      return null;
    },
  };
  const areaForm = {
    elements: { zip: zipInput },
    matches: (sel) => sel === '[data-area-form]',
  };
  const consentListeners = [];
  const consentInput = {
    checked: false,
    addEventListener(type, fn) {
      if (type === 'change') consentListeners.push(fn);
    },
  };
  const reportFormListeners = [];
  const reportForm = withReportForm
    ? {
        dataset: { sitekey: '0x4AAA-test' },
        elements: { consent: consentInput },
        matches: (sel) => sel === '[data-report-form]',
        querySelector: () => ({ textContent: '', dataset: {} }),
        addEventListener(type, fn) {
          reportFormListeners.push({ type, fn });
        },
      }
    : null;

  const root = {
    querySelector(sel) {
      if (sel === '[data-area-status]') return statusEl;
      if (sel === '[data-confirm]') return confirmBox;
      if (sel === '[data-confirm-yes]') return confirmYes;
      if (sel === '[data-confirm-change]') return confirmChange;
      if (sel === '#area-zip') return zipInput;
      if (sel === '[data-result]') return resultOut;
      if (sel === '[data-report-form]') return reportForm;
      return null;
    },
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
  };
  return { root, areaForm, zipInput, statusEl, confirmBox, resultOut, reportFormListeners, consentInput, consentListeners };
}

test('report-widget init() performs zero pre-submit /api/area lookups and preserves explicit-ZIP, invalid-ZIP, and blank-ZIP submit flows', async () => {
  const savedWindow = globalThis.window;
  const savedNavigator = globalThis.navigator;
  const savedMatchMedia = globalThis.matchMedia;
  const savedDocument = globalThis.document;

  const storageMap = new Map();
  const appendedScripts = [];
  globalThis.window = {
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
    },
    requestIdleCallback: (cb) => cb(),
  };
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
  globalThis.matchMedia = () => ({ matches: true });
  globalThis.document = {
    head: { appendChild: (el) => appendedScripts.push(el) },
    createElement: (tag) => ({ tag }),
  };

  const fetchCalls = [];
  const statusHistory = [];
  globalThis.fetch = async (url, initOpts) => {
    fetchCalls.push({ url: String(url), headers: initOpts?.headers || {} });
    const hasZip = String(url).includes('?zip=94612');
    return Response.json({
      location: hasZip
        ? { state: 'CA', state_name: 'California', county_fips: '06001', county_name: 'Alameda County', source: 'zip' }
        : { state: 'CA', state_name: 'California', county_fips: '06073', county_name: 'San Diego County', source: 'ip' },
      level: { level: 1, label: 'Low', week_ending: '2026-12-19', kind: 'live', stale: false },
      official: {},
      highlights: {},
      community: { suppressed: true, badge: 'Fewer than 5 reports', label: 'Fewer than 5 reports this week.', note: 'Self-reported.' },
      meaning: 'The CDC-based respiratory index for California is low for the week ending Dec 19, 2026.',
      sources: [],
      generated_at: '2026-12-28T12:00:00Z',
    });
  };

  try {
    const widget = await import('../src/scripts/report-widget.js');
    const dom = makeWidgetDom({ withReportForm: true });
    let statusVal = '';
    Object.defineProperty(dom.statusEl, 'textContent', {
      get: () => statusVal,
      set: (v) => {
        statusVal = v;
        if (v) statusHistory.push(v);
      },
    });

    // 1. init() on focus/pointerdown makes ZERO network calls and loads ZERO Turnstile scripts
    const api = widget.init(dom.root);
    assert.equal(fetchCalls.length, 0, 'no silent pre-submit /api/area request on init');
    assert.equal(dom.confirmBox.hidden, true);
    assert.equal(appendedScripts.length, 0, 'no Turnstile script loaded on init');
    assert.equal(
      dom.reportFormListeners.some((l) => l.type === 'focusin'),
      false,
      'report form does not preload Turnstile on focusin before consent'
    );

    // 2. Invalid ZIP submit -> client-side validation error, ZERO network calls
    dom.zipInput.value = '12';
    await api.handleSubmit(dom.areaForm);
    assert.equal(fetchCalls.length, 0, 'invalid ZIP makes zero network requests');
    assert.equal(dom.statusEl.textContent, 'Please enter a 5-digit U.S. ZIP code.');
    assert.equal(dom.statusEl.dataset.state, 'error');

    // 3. Synthetic valid 5-digit ZIP submit -> ONLY /api/area?zip=94612, dated loading copy, zero localStorage writes
    statusHistory.length = 0;
    dom.zipInput.value = '94612';
    await api.handleSubmit(dom.areaForm);
    assert.deepEqual(
      fetchCalls.map((c) => c.url),
      ['/api/area?zip=94612']
    );
    assert.ok(statusHistory.includes('Loading dated CDC observations…'));
    assert.equal(
      statusHistory.some((s) => /this week/i.test(s)),
      false,
      'never claims lagged CDC observations are "this week’s CDC data"'
    );
    assert.match(dom.resultOut.innerHTML, /Alameda County, CA/);
    assert.match(dom.resultOut.innerHTML, /Location from the ZIP code you entered\./);
    assert.equal(storageMap.size, 0, 'area lookup writes nothing to localStorage');

    // 4. Clearing input to blank and submitting -> fetches /api/area fresh (never reuses prior explicit-ZIP result)
    dom.zipInput.value = '';
    await api.handleSubmit(dom.areaForm);
    assert.deepEqual(
      fetchCalls.map((c) => c.url),
      ['/api/area?zip=94612', '/api/area']
    );
    assert.match(dom.resultOut.innerHTML, /San Diego County, CA/);
    assert.match(dom.resultOut.innerHTML, /Location approximate, from your internet connection\./);
    assert.equal(storageMap.size, 0);
  } finally {
    globalThis.window = savedWindow;
    if (savedNavigator === undefined) delete globalThis.navigator;
    else Object.defineProperty(globalThis, 'navigator', { value: savedNavigator, configurable: true });
    globalThis.matchMedia = savedMatchMedia;
    globalThis.document = savedDocument;
  }
});

// --- 3. Analytics consent revocation / disableGa4 -------------------------- //

test('disableGa4 sets window ga-disable flag and expires only _ga / _ga_* cookies', () => {
  const writes = [];
  const doc = {
    get cookie() {
      return '_ga=GA1.1.123; _ga_65H1FJWYLR=GS1.1.456; other_cookie=keep';
    },
    set cookie(v) {
      writes.push(v);
    },
    head: { appendChild() {} },
    createElement: (tag) => ({ tag }),
    querySelector: () => null,
  };
  const win = { location: { hostname: 'flufollower.com' } };
  disableGa4('G-65H1FJWYLR', doc, win);
  assert.equal(win['ga-disable-G-65H1FJWYLR'], true);
  assert.ok(writes.some((w) => w.startsWith('_ga=;')));
  assert.ok(writes.some((w) => w.startsWith('_ga_65H1FJWYLR=;')));
  assert.equal(writes.some((w) => w.startsWith('other_cookie=')), false);

  // Re-granting clears the disable flag
  ga4Vendor('G-65H1FJWYLR', doc, win).load();
  assert.equal('ga-disable-G-65H1FJWYLR' in win, false);
});

// --- 4. Authoritative privacy notices, vendor register, holds & retention -- //

test('privacy policy, consumer health notice, consent center, and vendor register match live code, dormant form, and UNKNOWN external retention', () => {
  const ctx = buildPageCtx();
  const homePage = home(ctx);
  const privacyPage = privacy(ctx);
  const healthPage = consumerHealthDataPrivacy(ctx);
  const vendorsPage = vendors(ctx);
  const consentPage = consent(ctx);

  const privacyText = plain(privacyPage.body);
  const healthText = plain(healthPage.body);
  const vendorsText = plain(vendorsPage.body);
  const consentText = plain(consentPage.body);

  // Dormant symptom form & ad/affiliate holds
  assert.equal(site.turnstile.siteKey, '');
  assert.equal(site.ads.publisherId, '');
  assert.equal(seasonKit.title, '');
  assert.match(homePage.body, /data-area-form/);
  assert.doesNotMatch(homePage.body, /data-report-form|action="\/api\/report"/);
  assert.match(homePage.body, /data-empty="true" aria-hidden="true" data-ad-slot="/);

  // Consistent privacy contact address across all four privacy surfaces
  const expectedEmail = privacyEmail();
  assert.equal(expectedEmail, 'admin@oakandmain.dev');
  for (const [name, html] of [
    ['/privacy/', privacyPage.body],
    ['/consumer-health-data-privacy/', healthPage.body],
    ['/vendors/', vendorsPage.body],
    ['/consent/', consentPage.body],
  ]) {
    assert.ok(html.includes(expectedEmail), `${name} includes ${expectedEmail}`);
  }

  // Single authoritative processor list rendered in BOTH /privacy/ and /vendors/
  for (const p of processors) {
    assert.ok(privacyText.includes(p.vendor), `/privacy/ names ${p.vendor}`);
    assert.ok(privacyText.includes(p.service), `/privacy/ names ${p.service}`);
    assert.ok(privacyText.includes(p.status), `/privacy/ includes status for ${p.key}`);
    assert.ok(vendorsText.includes(p.vendor), `/vendors/ names ${p.vendor}`);
    assert.ok(vendorsText.includes(p.service), `/vendors/ names ${p.service}`);
    assert.ok(vendorsText.includes(p.status), `/vendors/ includes status for ${p.key}`);
  }

  // Dormant Turnstile & symptom reporting accurately disclosed (never "Engaged" or "can send" while closed)
  assert.doesNotMatch(privacyText + vendorsText, /\bEngaged\b/);
  assert.match(privacyText, /Symptom reporting is currently closed/i);
  assert.match(healthText, /Symptom reports are not open right now/i);
  assert.doesNotMatch(healthText, /without sending anything/i);

  // No false claim that visitor browsers fetch directly from data.cdc.gov bypassing our servers
  assert.doesNotMatch(privacyText + vendorsText, /fetched directly from the CDC.*by your own browser|Fetching public-domain surveillance data directly in your browser/i);
  assert.match(privacyText, /ingest\.oakandmain\.dev/);
  assert.match(privacyText, /\/data\/snapshot\.json/);

  // Explicit distinction between zero DB rows and HTTP request/cache/edge processing on GET /api/area
  assert.match(privacyText, /GET \/api\/area/);
  assert.match(privacyText, /public, max-age=900/);
  assert.match(privacyText, /private, max-age=900/);
  assert.match(privacyText, /Referrer-Policy: no-referrer/);
  assert.match(privacyText, /flutrack-state/);

  // Unconfigured external log and analytics retention windows remain explicitly UNKNOWN
  assert.match(privacyText, /unknown from (?:repository|source) configuration/i);
  assert.match(vendorsText, /UNKNOWN/);

  // Active ad hold stated plainly
  assert.match(privacyText, /currently serves no advertising/i);
  assert.match(consentText, /currently serves no advertising/i);
});

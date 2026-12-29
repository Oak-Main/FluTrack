import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onRequestGet as area, LOOKUP_CACHE } from '../functions/api/area.js';
import { onRequestPost as report } from '../functions/api/report.js';
import { reportEnabled } from '../src/server/http.js';
import { PAGE_HEADERS } from '../src/server/page.js';
import { disableGa4, ga4Vendor, isSuppressedAnalyticsRoute, sanitizeAnalyticsParams } from '../src/scripts/analytics.js';
import { site, disclaimers, processors, privacyEmail, seasonKit } from '../build/lib/site.mjs';
import home from '../build/pages/home.mjs';
import notFound from '../build/pages/content/notfound.mjs';
import offline from '../build/pages/content/offline.mjs';
import privacy from '../build/pages/content/privacy.mjs';
import consumerHealthDataPrivacy from '../build/pages/content/consumer-health-data-privacy.mjs';
import vendors from '../build/pages/content/vendors.mjs';
import consent from '../build/pages/content/consent.mjs';
import { layout } from '../build/lib/layout.mjs';
import { states } from '../src/scripts/states-data.js';
import { computeModel } from '../src/scripts/model.js';
import { stateChip } from '../src/scripts/render.js';
import { d1, kv, assets, cdcFetch } from './helpers/cloudflare.mjs';

const ORIGIN = 'https://flufollower.com';
const US_CF = { country: 'US', regionCode: 'CA', postalCode: '92101', asn: 7922 };
const POISON_CF = new Proxy(
  {},
  {
    get(_target, prop) {
      throw new Error(`GET /api/area must not access request.cf.${String(prop)}`);
    },
  }
);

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

test('GET /api/area enforces private, no-store and explicit 5-digit ZIP only without implicit IP fallback', async () => {
  assert.equal(LOOKUP_CACHE, 'private, no-store');

  // Explicit 5-digit synthetic ZIP (JSON) -> private, no-store, noindex, no-referrer, Vary: Accept, zero request.cf access
  const explicitJson = await getAreaReq('/api/area?zip=94612', { cf: POISON_CF, headers: { Accept: 'application/json' } });
  assert.equal(explicitJson.status, 200);
  assert.equal(explicitJson.headers.get('cache-control'), 'private, no-store');
  assert.equal(explicitJson.headers.get('vary'), 'Accept');
  assert.equal(explicitJson.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(explicitJson.headers.get('x-robots-tag'), 'noindex');
  assert.equal(explicitJson.headers.get('x-content-type-options'), 'nosniff');
  const explicitPayload = await explicitJson.json();
  assert.equal(explicitPayload.location.source, 'zip');
  assert.equal(explicitPayload.location.county_fips, '06001');
  assert.doesNotMatch(JSON.stringify(explicitPayload), /94612/, '5-digit ZIP is never echoed in payload');

  // Explicit 5-digit ZIP with format=json override under Accept: text/html -> JSON, private, no-store
  const forcedJson = await getAreaReq('/api/area?zip=94612&format=json', { cf: POISON_CF, headers: { Accept: 'text/html' } });
  assert.equal(forcedJson.status, 200);
  assert.match(forcedJson.headers.get('content-type'), /application\/json/);
  assert.equal(forcedJson.headers.get('cache-control'), 'private, no-store');

  // Explicit ZIP HTML (no-JS path) -> private, no-store, script-src 'none', no-referrer meta + header, noindex, Vary: Accept
  const explicitHtmlRes = await getAreaReq('/api/area?zip=94612', { cf: POISON_CF, headers: { Accept: 'text/html' } });
  assert.equal(explicitHtmlRes.status, 200);
  assert.equal(explicitHtmlRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(explicitHtmlRes.headers.get('vary'), 'Accept');
  assert.equal(explicitHtmlRes.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(explicitHtmlRes.headers.get('x-robots-tag'), 'noindex');
  assert.match(explicitHtmlRes.headers.get('content-security-policy'), /script-src 'none'/);
  const explicitHtml = await explicitHtmlRes.text();
  assert.match(explicitHtml, /<meta name="robots" content="noindex">/);
  assert.match(explicitHtml, /<meta name="referrer" content="no-referrer">/);
  assert.match(explicitHtml, /Location from the ZIP code you entered\./);
  assert.match(explicitHtml, /rel="noopener noreferrer">CDC: flu symptoms<\/a>/);
  assert.doesNotMatch(explicitHtml, /<script/i);

  // Blank, whitespace, ZIP+4, malformed, duplicate, unexpected param, and unknown-ZIP cases -> 422/404 with private, no-store and ZERO request.cf fallback
  for (const [path, accept, expectedStatus, expectedCode] of [
    ['/api/area', 'application/json', 422, 'bad_zip'],
    ['/api/area', 'text/html', 422, 'bad_zip'],
    ['/api/area?zip=', 'application/json', 422, 'bad_zip'],
    ['/api/area?zip=', 'text/html', 422, 'bad_zip'],
    ['/api/area?zip=%20%20', 'application/json', 422, 'bad_zip'],
    ['/api/area?zip=%2094612', 'application/json', 422, 'bad_zip'],
    ['/api/area?zip=94612%20', 'application/json', 422, 'bad_zip'],
    ['/api/area?zip=+94612', 'application/json', 422, 'bad_zip'],
    ['/api/area?zip=94612-1234', 'application/json', 422, 'bad_zip'],
    ['/api/area?zip=94612-1234', 'text/html', 422, 'bad_zip'],
    ['/api/area?zip=94612&zip=92101', 'application/json', 422, 'bad_zip'],
    ['/api/area?zip=94612&zip=94612', 'application/json', 422, 'bad_zip'],
    ['/api/area?zip=94612&zip=92101', 'text/html', 422, 'bad_zip'],
    ['/api/area?zip=94612&extra=1', 'application/json', 422, 'bad_zip'],
    ['/api/area?zip=94612&format=xml', 'application/json', 422, 'bad_zip'],
    ['/api/area?zip=94612&format=json&format=json', 'application/json', 422, 'bad_zip'],
    ['/api/area?zip=12', 'application/json', 422, 'bad_zip'],
    ['/api/area?zip=12', 'text/html', 422, 'bad_zip'],
    ['/api/area?zip=946120', 'application/json', 422, 'bad_zip'],
    ['/api/area?zip=abcde', 'application/json', 422, 'bad_zip'],
    ['/api/area?zip=00000', 'application/json', 404, 'zip_not_found'],
    ['/api/area?zip=00000', 'text/html', 404, 'zip_not_found'],
  ]) {
    const errRes = await getAreaReq(path, { cf: POISON_CF, headers: { Accept: accept } });
    assert.equal(errRes.status, expectedStatus, `${path} (${accept})`);
    assert.equal(errRes.headers.get('cache-control'), 'private, no-store', `${path} cache-control`);
    assert.equal(errRes.headers.get('vary'), 'Accept', `${path} vary`);
    assert.equal(errRes.headers.get('referrer-policy'), 'no-referrer', `${path} referrer-policy`);
    assert.equal(errRes.headers.get('x-robots-tag'), 'noindex', `${path} x-robots-tag`);
    if (accept === 'application/json') {
      const body = await errRes.json();
      assert.equal(body.error, expectedCode, `${path} error code`);
    } else {
      assert.match(errRes.headers.get('content-security-policy'), /script-src 'none'/, `${path} html csp`);
      const errHtml = await errRes.text();
      assert.match(errHtml, /<meta name="robots" content="noindex">/, `${path} html noindex`);
      assert.match(errHtml, /<meta name="referrer" content="no-referrer">/, `${path} html no-referrer`);
      assert.doesNotMatch(errHtml, /<script/i, `${path} html has zero scripts`);
    }
  }

  // Zero visitor lookup rows or symptom rows written across all lookups
  assert.equal(env.DB.q('SELECT * FROM reports').length, 0);
  assert.equal(env.DB.q('SELECT * FROM report_aggregates_daily').length, 0);
  for (const key of env.OFFICIAL_CACHE.store.keys()) {
    assert.match(key, /^official:(?:state|county):/, `KV holds only public CDC state/county docs, saw ${key}`);
  }
  assert.equal(PAGE_HEADERS['Referrer-Policy'], 'no-referrer');
});

test('wrangler.toml isolates preview builds/deployments from production D1 and KV bindings', async () => {
  const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  const prodMatch = toml.match(/^\s*\[env\.production\b/m);
  assert.ok(prodMatch && prodMatch.index != null, 'wrangler.toml must declare [env.production.*]');
  const prodStart = prodMatch.index;
  const previewBlock = toml.slice(0, prodStart);
  const prodBlock = toml.slice(prodStart);

  // Preview (top-level) block must NOT declare any D1 or KV bindings or production IDs
  assert.doesNotMatch(previewBlock, /^\s*\[\[\s*d1_databases\s*\]\]/m, 'no preview D1 binding');
  assert.doesNotMatch(previewBlock, /^\s*\[\[\s*kv_namespaces\s*\]\]/m, 'no preview KV binding');
  assert.doesNotMatch(previewBlock, /f3349920-cdfd-4513-b5f3-53f25bb25301/, 'production D1 ID absent from preview scope');
  assert.doesNotMatch(previewBlock, /91b560ebf86148e0b8c9cc29b1aa48cc/, 'production KV ID absent from preview scope');
  assert.match(previewBlock, /FEATURE_REPORT\s*=\s*"false"/, 'preview keeps symptom reporting off');

  // Production block retains exact D1, KV, and vars bindings, with FEATURE_REPORT explicitly disabled in both preview and production
  assert.match(prodBlock, /\[\[env\.production\.d1_databases\]\]/);
  assert.match(prodBlock, /database_id\s*=\s*"f3349920-cdfd-4513-b5f3-53f25bb25301"/);
  assert.match(prodBlock, /\[\[env\.production\.kv_namespaces\]\]/);
  assert.match(prodBlock, /id\s*=\s*"91b560ebf86148e0b8c9cc29b1aa48cc"/);
  assert.match(prodBlock, /FEATURE_REPORT\s*=\s*"false"/, 'production keeps symptom reporting off');
  assert.match(prodBlock, /LIVE_PRERENDER\s*=\s*"require"/);

  // Fail-closed default when FEATURE_REPORT is unset or "false"
  assert.equal(reportEnabled({}), false, 'reportEnabled fails closed when unset');
  assert.equal(reportEnabled({ FEATURE_REPORT: 'false' }), false);
  assert.equal(reportEnabled({ FEATURE_REPORT: 'true' }), true);
  assert.equal(site.features.report, false, 'site.features.report defaults to false');

  // Runtime proof: production-like env with FEATURE_REPORT="false" rejects POST /api/report with 503 reporting_paused before touching D1/KV
  const prodDisabledReq = new Request(`${ORIGIN}/api/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ feeling: 'fine', consent: true, zip: '94612' }),
  });
  const prodDisabledRes = await report({
    request: prodDisabledReq,
    env: { ...env, FEATURE_REPORT: 'false', TURNSTILE_SECRET: 'secret' },
    waitUntil() {},
  });
  assert.equal(prodDisabledRes.status, 503);
  assert.equal((await prodDisabledRes.json()).error, 'reporting_paused');

  // Runtime proof: preview environment with unbound DB and OFFICIAL_CACHE still serves /api/area?zip=94612 cleanly
  const previewEnv = { ASSETS: assets(), FEATURE_REPORT: 'false' };
  const previewReq = new Request('https://preview-branch.flufollower.pages.dev/api/area?zip=94612', {
    headers: { Accept: 'application/json' },
  });
  Object.defineProperty(previewReq, 'cf', { value: POISON_CF });
  const previewRes = await area({ request: previewReq, env: previewEnv, waitUntil() {} });
  assert.equal(previewRes.status, 200);
  assert.equal(previewRes.headers.get('cache-control'), 'private, no-store');
  const previewPayload = await previewRes.json();
  assert.equal(previewPayload.location.county_fips, '06001');
  assert.equal(previewPayload.community.suppressed, true);

  const previewReportReq = new Request('https://preview-branch.flufollower.pages.dev/api/report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', origin: 'https://preview-branch.flufollower.pages.dev' },
    body: JSON.stringify({ feeling: 'fine', consent: true, zip: '94612' }),
  });
  const previewReportRes = await report({ request: previewReportReq, env: previewEnv, waitUntil() {} });
  assert.equal(previewReportRes.status, 503);
  assert.equal((await previewReportRes.json()).error, 'reporting_paused');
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

test('report-widget init() performs zero pre-submit /api/area lookups and requires an explicit 5-digit ZIP without IP fallback', async () => {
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
    return Response.json({
      location: { state: 'CA', state_name: 'California', county_fips: '06001', county_name: 'Alameda County', source: 'zip' },
      level: { level: 1, label: 'Low', week_ending: '2026-12-19', kind: 'live', stale: false },
      official: {},
      highlights: {},
      community: { suppressed: true, badge: 'Fewer than 5 reports', label: 'Fewer than 5 reports this week.', note: 'Self-reported.' },
      meaning: 'The CDC-based respiratory index for California is low for the week ending Dec 19, 2026.',
      sources: [],
      generated_at: '2026-12-29T10:00:00Z',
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
    assert.equal(appendedScripts.length, 0, 'no Turnstile script loaded on init');
    assert.equal(
      dom.reportFormListeners.some((l) => l.type === 'focusin'),
      false,
      'report form does not preload Turnstile on focusin before consent'
    );

    // 2. Blank, whitespace, short, non-digit, and ZIP+4 submits -> client-side validation error, ZERO network calls, ZERO IP fallback
    for (const badInput of ['', '     ', ' 94612', '94612 ', '12', 'abcde', '94612-1234']) {
      dom.zipInput.value = badInput;
      await api.handleSubmit(dom.areaForm);
      assert.equal(fetchCalls.length, 0, `bad input "${badInput}" makes zero network requests`);
      assert.equal(dom.statusEl.textContent, 'Please enter a 5-digit U.S. ZIP code.');
      assert.equal(dom.statusEl.dataset.state, 'error');
    }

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
  } finally {
    globalThis.window = savedWindow;
    if (savedNavigator === undefined) delete globalThis.navigator;
    else Object.defineProperty(globalThis, 'navigator', { value: savedNavigator, configurable: true });
    globalThis.matchMedia = savedMatchMedia;
    globalThis.document = savedDocument;
  }
});

// --- 3. Analytics consent revocation, error-route suppression & sanitization - //

test('disableGa4, error-route suppression, noindex error CSP/referrer meta, and query/referrer sanitization prevent leakage', () => {
  const writes = [];
  const appended = [];
  let robotsContent = 'index,follow,max-image-preview:large';
  let referrer = 'https://flufollower.com/api/area?zip=94612';
  const doc = {
    get cookie() {
      return '_ga=GA1.1.123; _ga_65H1FJWYLR=GS1.1.456; other_cookie=keep';
    },
    set cookie(v) {
      writes.push(v);
    },
    get referrer() {
      return referrer;
    },
    head: { appendChild: (el) => appended.push(el) },
    createElement: (tag) => ({ tag }),
    querySelector: (sel) => {
      if (sel === 'meta[name="robots"]') return { getAttribute: () => robotsContent };
      return null;
    },
  };
  const win = {
    location: {
      origin: 'https://flufollower.com',
      hostname: 'flufollower.com',
      pathname: '/',
      search: '?zip=94612',
      hash: '#check-area',
    },
  };
  disableGa4('G-65H1FJWYLR', doc, win);
  assert.equal(win['ga-disable-G-65H1FJWYLR'], true);
  assert.ok(writes.some((w) => w.startsWith('_ga=;')));
  assert.ok(writes.some((w) => w.startsWith('_ga_65H1FJWYLR=;')));
  assert.equal(writes.some((w) => w.startsWith('other_cookie=')), false);

  // Public page with accidental ?zip= query and /api/area referrer -> strips both before gtag config
  assert.equal(isSuppressedAnalyticsRoute(doc, win), false);
  assert.deepEqual(sanitizeAnalyticsParams(doc, win), {
    page_location: 'https://flufollower.com/',
    page_referrer: '',
  });
  referrer = 'https://flufollower.com/states/?filter=west#top';
  assert.deepEqual(sanitizeAnalyticsParams(doc, win), {
    page_location: 'https://flufollower.com/',
    page_referrer: 'https://flufollower.com/states/',
  });
  referrer = 'https://news.example.org/article?zip=94612';
  assert.deepEqual(sanitizeAnalyticsParams(doc, win), {
    page_location: 'https://flufollower.com/',
    page_referrer: 'https://news.example.org/',
  });

  ga4Vendor('G-65H1FJWYLR', doc, win).load();
  assert.equal('ga-disable-G-65H1FJWYLR' in win, false);
  assert.equal(appended.length, 1);
  const configCall = win.dataLayer.find((a) => a[0] === 'config');
  assert.equal(configCall[1], 'G-65H1FJWYLR');
  assert.deepEqual(configCall[2], {
    page_location: 'https://flufollower.com/',
    page_referrer: 'https://news.example.org/',
  });

  // Error / noindex / lookup routes never load gtag.js or fire config
  for (const [pathname, robots] of [
    ['/api/area', 'index,follow'],
    ['/404.html', 'noindex,follow'],
    ['/offline.html', 'noindex,follow'],
    ['/mistyped-lookup', 'noindex,follow'],
  ]) {
    robotsContent = robots;
    const errAppended = [];
    const errDoc = { ...doc, head: { appendChild: (el) => errAppended.push(el) } };
    const errWin = { location: { origin: 'https://flufollower.com', hostname: 'flufollower.com', pathname, search: '?zip=94612' } };
    assert.equal(isSuppressedAnalyticsRoute(errDoc, errWin), true, pathname);
    ga4Vendor('G-65H1FJWYLR', errDoc, errWin).load();
    assert.equal(errAppended.length, 0, `${pathname} must never load gtag.js`);
    assert.equal(errWin['ga-disable-G-65H1FJWYLR'], true, `${pathname} sets ga-disable`);
  }

  // Static /404.html and /offline.html templates emit no-referrer and self-only CSP meta tags
  const ctx = buildPageCtx();
  for (const errPage of [notFound(ctx), offline(ctx)]) {
    const rendered = layout(errPage);
    assert.match(rendered, /<meta name="robots" content="noindex,follow">/);
    assert.match(rendered, /<meta name="referrer" content="no-referrer">/);
    assert.match(rendered, /<meta http-equiv="Content-Security-Policy" content="[^"]*connect-src 'self'/);
    assert.doesNotMatch(rendered, /<meta http-equiv="Content-Security-Policy" content="[^"]*cloudflareinsights/);
  }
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

  // Disabled Turnstile & symptom reporting accurately disclosed (FEATURE_REPORT=false in preview & production)
  assert.doesNotMatch(privacyText + vendorsText, /\bEngaged\b/);
  assert.match(privacyText, /Symptom reporting is currently disabled in both production and preview/i);
  assert.match(healthText, /Symptom reporting is disabled right now in both production and preview/i);
  assert.match(vendorsText, /FEATURE_REPORT=false/);
  assert.doesNotMatch(healthText, /without sending anything/i);

  // Pseudonymized individual report rows explicitly distinguished from anonymous aggregate county totals
  assert.match(privacyText, /pseudonymized individual report rows/i);
  assert.match(privacyText, /anonymous daily county aggregate totals/i);
  assert.match(healthText, /stored as a pseudonymized event-level row/i);
  assert.match(healthText, /anonymous aggregate county counts/i);
  assert.match(vendorsText, /pseudonymized raw report rows/i);

  // No unsupported production database zero-record assertions (since live production D1 was not queried)
  assert.doesNotMatch(
    privacyText + healthText + vendorsText + consentText,
    /no visitor symptom records exist in our database|0 visitor symptom records collected|zero symptom report rows exist|FluTrack holds no visitor symptom records|0 symptom records collected/i
  );

  // First-party GA4 gtag('config', …) sanitization explicitly distinguished from external Google runtime /g/collect payloads
  assert.match(privacyText, /configures gtag\('config', 'G-65H1FJWYLR'/);
  assert.match(privacyText, /live outbound Google \/g\/collect payloads are governed by Google's runtime script/i);
  assert.match(vendorsText, /not exercised against Google servers in offline verification/i);
  assert.match(consentText, /configures gtag\("config"/);

  // Sanitized CSP telemetry & service-worker query/private/no-store/error non-caching disclosed
  assert.match(privacyText, /allowlisted CSP directive name and sanitized origin \+ pathname URIs/i);
  assert.match(privacyText, /excluding query strings, URL fragments, credentials, raw script samples/i);
  assert.match(privacyText, /bypasses \/api\/\* and every query-bearing URL/i);
  assert.match(consentText, /allowlisted directive and origin\/path only/i);

  // No false claim that visitor browsers fetch directly from data.cdc.gov bypassing our servers
  assert.doesNotMatch(privacyText + vendorsText, /fetched directly from the CDC.*by your own browser|Fetching public-domain surveillance data directly in your browser/i);
  assert.match(privacyText, /ingest\.oakandmain\.dev/);
  assert.match(privacyText, /\/data\/snapshot\.json/);

  // Explicit distinction between zero DB rows and HTTP request/cache/edge processing on GET /api/area
  assert.match(privacyText, /GET \/api\/area/);
  assert.match(privacyText, /Cache-Control: private, no-store/);
  assert.doesNotMatch(privacyText + vendorsText, /public, max-age=900|private, max-age=900/);
  assert.doesNotMatch(homePage.body, /Leave it blank and we'll use your approximate location/i);
  assert.match(homePage.body, /id="area-zip"[^>]*\brequired\b/);
  assert.match(privacyText, /no silent or blank-ZIP IP geolocation fallback/i);
  assert.match(privacyText, /Referrer-Policy: no-referrer/);
  assert.match(privacyText, /flutrack-state/);
  assert.match(privacyText, /inactive devices/i);

  // Preserved WA / NV / CT consumer health data review item & statutory scope
  assert.match(healthText, /My Health My Data Act \(RCW 19\.373\)/);
  assert.match(healthText, /SB 370/);
  assert.match(healthText, /Connecticut/);
  const followups = readFileSync(new URL('../FOLLOWUPS.md', import.meta.url), 'utf8');
  assert.match(followups, /WA My Health My Data Act \(RCW 19\.373\) \/ NV SB 370 \/\s*CT consumer health data/);

  // Unconfigured external log and analytics retention windows remain explicitly UNKNOWN
  assert.match(privacyText, /unknown from (?:repository|source) configuration/i);
  assert.match(vendorsText, /UNKNOWN/);
  assert.match(consentText, /unknown in repository configuration/i);

  // Active ad hold stated plainly
  assert.match(privacyText, /currently serves no advertising/i);
  assert.match(consentText, /currently serves no advertising/i);
});

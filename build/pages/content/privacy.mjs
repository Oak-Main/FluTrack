import { escapeHtml } from '../../../src/scripts/util.js';
import { icon } from '../../../src/scripts/icons.js';
import { pageHeader, prose, revisedOn, revisedLabel } from '../../lib/partials.mjs';
import { breadcrumbLd } from '../../lib/seo.mjs';
import { processors, privacyEmail, contactHref, postalAddressLine } from '../../lib/site.mjs';

/**
 * /privacy/ — Privacy Policy.
 *
 * Written strictly to what the deployed code and bindings actually do, and
 * synchronized with `processors` and `privacyEmail()` in build/lib/site.mjs so
 * /privacy/ and /vendors/ never disagree. Distinguishes zero application-level
 * visitor/symptom database records from network request processing, HTTP
 * caching, and external provider log settings (keeping unconfigured external
 * retention windows explicitly UNKNOWN rather than guessed).
 */
export default function privacy(ctx) {
  const { site, disclaimers } = ctx;
  const generalEmail = escapeHtml(site.publisher.email);
  const rightsAddr = privacyEmail();
  const rightsLink = rightsAddr
    ? `<a href="mailto:${escapeHtml(rightsAddr)}">${escapeHtml(rightsAddr)}</a>`
    : `<a href="${contactHref()}">our contact page</a>`;
  const addressLine = postalAddressLine();
  const reportingOpen = Boolean(site.turnstile?.siteKey) && site.features?.report !== false;
  const adsOpen = Boolean(site.ads?.publisherId);

  const crumbs = [
    { name: 'Home', path: '/' },
    { name: 'Privacy Policy', path: '/privacy/' },
  ];

  const processorList = processors
    .map(
      (p) =>
        `<li><strong>${escapeHtml(p.vendor)}</strong> — ${escapeHtml(p.service)} (<em>${escapeHtml(
          p.status
        )}</em>): ${escapeHtml(p.purpose)}. Data handled: ${escapeHtml(
          p.dataCategories
        )}. Retention: ${escapeHtml(p.retention)}.</li>`
    )
    .join('\n      ');

  const body = `
  ${pageHeader({
    eyebrow: 'Privacy',
    title: 'Privacy Policy',
    lede:
      'FluTrack is a data-visualization utility, not a data-collection business. This policy explains, in plain language, what is processed when you read the site or look up an area — what we store, what we do not store, and the choices you have over it.',
  })}

  ${prose(
    `
    <p>This Privacy Policy describes how ${escapeHtml(site.publisher.legalName)}, operating FluTrack (“FluTrack”, “we”, “us”), handles information when you visit ${escapeHtml(
      site.origin.replace(/^https?:\/\//, '')
    )} and use its features. If anything here is unclear, email ${rightsLink} (or <a href="mailto:${generalEmail}">${generalEmail}</a>) and a real person will answer.</p>

    <div class="callout">
      <p class="callout__title">${icon('check')} The short version</p>
      <p class="text-secondary">You can read the CDC respiratory index for every state without creating an account or giving us an email address. ${
        reportingOpen
          ? 'Optional symptom reports require a fresh consent tick every time: individual submissions are stored in pseudonymized form for up to 90 days and shown publicly only as anonymous county totals.'
          : 'Symptom reporting is currently disabled in both production and preview (<code>FEATURE_REPORT=false</code>): no symptom form is rendered in the site build and <code>POST /api/report</code> rejects submissions with HTTP 503.'
      } Checking a county with “Check your area” requires an explicit 5-digit U.S. ZIP code (never an automatic or blank-ZIP IP location lookup), marks every lookup response <code>Cache-Control: private, no-store</code>, and writes no lookup row to our database, though your HTTP request is processed by our Cloudflare function as described below. ${
        adsOpen ? '' : 'FluTrack currently serves no advertising. '
      }Google Analytics 4 stays off unless you explicitly allow analytics storage.</p>
    </div>

    <h2>Who we are</h2>
    <p>FluTrack is an independent publisher operated by <strong>${escapeHtml(
      site.publisher.legalName
    )}</strong>${addressLine ? ` (${escapeHtml(addressLine)})` : ''} that turns public-domain CDC respiratory surveillance data into a plain-English, state-level index for flu, RSV and COVID-19. We are the data controller responsible for the information described in this policy. ${escapeHtml(
      disclaimers.notAffiliated
    )}</p>
    <p>You can reach us about privacy questions or rights requests at ${rightsLink}, or for general editorial inquiries at <a href="mailto:${generalEmail}">${generalEmail}</a>.</p>

    <h2>What we handle</h2>
    <p>We keep data collection to the minimum needed to serve dated public surveillance figures. It is important to separate <strong>application database writes</strong> (our county lookup writes no visitor lookup rows, and symptom reporting is disabled in this release) from <strong>network processing, edge telemetry and HTTP caching</strong>, which still occur whenever your browser requests a page or lookup.</p>

    <h3>1. Information you send us directly</h3>
    <p>The site has no accounts, logins, or email signups. If you choose to email us, we receive your <strong>email address</strong> and whatever you write, and we use them only to answer your message.</p>

    <h3>2. Network requests, edge logs and analytics</h3>
    <p>FluTrack application code writes <strong>no visitor request log table</strong> to its own database. However, every web request — including HTML pages, static assets, public Markdown copies (<code>/*.md</code> and <code>/llms.txt</code>), feed refreshes from our first-party Cloudflare mirror (<code>ingest.oakandmain.dev</code>), and <code>GET /api/area</code> lookups — is served over HTTPS through our infrastructure host, <strong>Cloudflare, Inc.</strong> At the network edge, Cloudflare processes standard HTTP metadata: your IP address, request timestamp, the full requested URL (including <code>?zip=</code> when you submit an explicit 5-digit ZIP code), HTTP headers such as <code>User-Agent</code>, <code>Accept</code> and <code>Referer</code> (where sent by your browser), and standard Cloudflare edge connection metadata (<code>request.cf</code>; <code>GET /api/area</code> does not read <code>request.cf</code> or derive location from IP). On public routes served through our shared Markdown edge worker, automated AI crawler fetches, AI-assistant referrer visits and <code>Accept: text/markdown</code> requests record only pathname-level telemetry (hostname, path without any query string, AI user-agent family or AI referrer hostname, and HTTP status — never your IP address, cookies or <code>?zip=</code> query parameter). Our Content-Security-Policy violation endpoint (<code>POST /api/csp-report</code>) logs only an allowlisted CSP directive name and sanitized <code>origin + pathname</code> URIs to the Workers log stream — excluding query strings, URL fragments, credentials, raw script samples, IP addresses, user-agents and cookies. Cloudflare's exact platform retention windows for edge logs, Workers observability logs and shared AEO D1 telemetry are governed by Cloudflare/account settings and are not configured in this repository (<strong>unknown</strong> from repository configuration).</p>
    <p>We measure aggregate traffic on public indexable pages with two tools, and we do not attempt to identify individual visitors from either. <strong>Cloudflare Web Analytics</strong> is injected at the Cloudflare edge on public pages in production; it is cookieless, stores nothing on your device, and is blocked by Content-Security-Policy on <code>/api/area</code> HTML pages and non-indexable <code>/404.html</code> and <code>/offline.html</code> pages. <strong>Google Analytics 4</strong> (Google LLC) sets first-party cookies (<code>_ga</code>, <code>_ga_*</code>) to measure public pages viewed, sanitized referrer, device class and coarse IP-derived geography — and <strong>loads only if you explicitly allow analytics storage</strong> on our <a href="/consent/">privacy choices</a> page or banner. Even when analytics consent is granted, FluTrack's first-party bootstrap (<code>analytics.js</code>) never registers or loads Google Analytics 4 on <code>/api/*</code> lookup routes or non-indexable error/offline routes (<code>/404.html</code>, <code>/offline.html</code>), and on public pages it configures <code>gtag('config', 'G-65H1FJWYLR', …)</code> with a query-free <code>page_location</code> (origin and pathname only, stripping query strings such as <code>?zip=</code> and URL fragments) and a sanitized <code>page_referrer</code> (stripping query strings and lookup/error paths). Once Google's external <code>gtag.js</code> script loads in a consenting browser, Google's own script executes in the page and transmits standard HTTPS metadata (such as your IP address and browser headers) and Google-collected client parameters to Google LLC under <a href="https://policies.google.com/privacy">Google's Privacy Policy</a> (live outbound Google <code>/g/collect</code> payloads are governed by Google's runtime script rather than verified offline in this repository). FluTrack does not use Cloudflare Zaraz or the fleet edge <code>ga4-inject</code> fallback (which excludes <code>flufollower.com</code>). A Global Privacy Control (GPC) signal from your browser is automatically recorded as rejecting non-essential storage. Rejecting or withdrawing consent on <a href="/consent/">/consent/</a> disables GA4 in your browser and expires first-party <code>_ga</code> cookies. Exact underlying analytics retention windows in Cloudflare Web Analytics and the Google Analytics 4 property are governed by those platforms' account/property settings and are not configured in this repository (<strong>unknown</strong> from repository configuration). Google also offers a <a href="https://tools.google.com/dlpage/gaoptout">browser opt-out add-on</a>.</p>

    <h3>3. County lookup (“Check your area”)</h3>
    <p>The home page's “Check your area” form runs <strong>only when you submit it with a 5-digit U.S. ZIP code</strong> — loading the page, scrolling, or focusing the ZIP box makes no lookup request, and there is no silent or blank-ZIP IP geolocation fallback:</p>
    <ul>
      <li><strong>Explicit 5-digit U.S. ZIP code only:</strong> <code>GET /api/area</code> accepts only a single 5-digit U.S. ZIP code (<code>?zip=&lt;5-digit-ZIP&gt;</code>, optionally paired with <code>format=json</code>). Blank submissions, whitespace-padded values, 9-digit <code>ZIP+4</code> codes, non-digit strings, duplicate <code>zip</code> parameters, or unexpected query parameters are rejected with HTTP 422 (<code>bad_zip</code>) — client-side with zero network calls when JavaScript is on, and by the server without reading <code>request.cf</code> or falling back to approximate IP location when JavaScript is off or the endpoint is called directly. Unknown 5-digit ZIP codes return HTTP 404 (<code>zip_not_found</code>).</li>
      <li><strong>No database lookup write and <code>private, no-store</code> on every response:</strong> our Cloudflare Pages Function resolves a valid 5-digit ZIP once against a Census ZCTA-to-county crosswalk (using static <code>/data/zip3/*.json</code> shards or the production crosswalk table; preview deployments do not bind production D1 or Workers KV) and returns dated CDC state and county readings plus any daily county community count. FluTrack writes <strong>no visitor lookup row</strong> to D1 or Workers KV, and writes nothing to <code>localStorage</code> or cookies. Every <code>GET /api/area</code> response — 200 JSON, 200 no-JS HTML, and 422/404 JSON or HTML error responses — carries <code>Cache-Control: private, no-store</code>, <code>Referrer-Policy: no-referrer</code>, <code>X-Robots-Tag: noindex</code>, and <code>Vary: Accept</code>, so neither shared CDN caches nor browser HTTP disk caches store lookup responses. Note that the HTTPS request URL itself still traverses standard Cloudflare edge HTTP processing described in Section 2.</li>
      <li><strong>No scripts, beacons, referrer leakage or service-worker query/API caching:</strong> with JavaScript on, the lookup uses <code>fetch()</code> so your browser's address bar never changes to include <code>?zip=</code>. Without JavaScript, the server-rendered HTML page at <code>/api/area?zip=&lt;5-digit-ZIP&gt;</code> enforces <code>Content-Security-Policy: … script-src 'none' …</code> and <code>&lt;meta name="referrer" content="no-referrer"&gt;</code>, so zero scripts or analytics beacons can run and clicking away to a state report or external link sends no <code>Referer</code> header or <code>document.referrer</code>. FluTrack's service worker (<code>/sw.js</code>) bypasses <code>/api/*</code> and every query-bearing URL (including accidental <code>?zip=</code> navigations on any page), and refuses to write non-200 error responses or <code>Cache-Control: private</code> / <code>no-store</code> responses to browser Cache Storage; when an active returning browser loads a new release and activates the updated service worker, its <code>activate</code> step deletes older <code>flutrack-*</code> Cache Storage buckets on that browser before claiming clients (service-worker activation cannot clear storage on inactive devices that do not revisit the site, and does not alter historic CDN edge caches or provider logs).</li>
    </ul>

    <h3>4. Hero “Use my location” button — on tap only</h3>
    <p>Separately from the county lookup, the top state picker offers a “Use my location” button. It does nothing unless you tap it and grant your browser's geolocation prompt. If you do, your browser sends your device coordinates directly over HTTPS to the U.S. Federal Communications Commission's public <a href="https://geo.fcc.gov/">Area API geocoder</a> (<code>geo.fcc.gov</code>) once to look up which U.S. state you are in. <strong>FluTrack's servers never receive your coordinates.</strong> Your browser sets the state picker to the returned two-letter state code and saves only that state code locally in <code>localStorage</code> (<code>flutrack-state</code>) on your own device so the picker remembers your chosen state. FCC request logging and retention are governed by the <a href="https://www.fcc.gov/privacy-policy">FCC Privacy Policy</a> (exact retention unknown to FluTrack).</p>

    <h3>5. Symptom reports (pseudonymized submissions &amp; anonymous county aggregates) — ${reportingOpen ? 'optional' : 'currently disabled'}</h3>
    <p>${
      reportingOpen
        ? ''
        : '<strong>Symptom reporting is currently disabled in both production and preview (<code>FEATURE_REPORT=false</code>, with no Turnstile site key configured).</strong> No symptom-report form is rendered in the site build, Cloudflare Turnstile is not loaded, and <code>POST /api/report</code> rejects submissions immediately with HTTP 503 (<code>reporting_paused</code>) before reading or writing D1 or Workers KV. The description below and our <a href="/consumer-health-data-privacy/">consumer health data privacy notice</a> explain how reporting is designed to work if and when it is enabled after pre-launch review. '
    }If enabled in a future release, the “Report how you feel” form lets you contribute an optional report toward an aggregate county count, separating two distinct data tiers: (1) <strong>pseudonymized individual report rows</strong> stored in D1 for up to 90 days — requiring an unchecked consent tick every time and containing ticked symptoms, optional categorical age band / vaccination / test / household answers, county, state, three-digit ZIP prefix only where population exceeds 20,000, UTC calendar day and ISO week, and a daily-salted SHA-256 IP hash (<code>ip_hash</code>) for rate limiting (never your name, email, raw IP address, exact coordinates, full 5-digit ZIP code, time of day, or free text); and (2) <strong>anonymous daily county aggregate totals</strong> containing counts only (with no individual answers, no <code>zip3</code> and no <code>ip_hash</code>) and suppressed whenever weekly county reports are fewer than five. Reports are never shared with analytics or advertising vendors. Full details are in our <a href="/consumer-health-data-privacy/">consumer health data privacy notice</a>.</p>

    <div class="table-wrap">
      <table>
        <caption class="visually-hidden">Summary of data handled by FluTrack, why it is handled, and retention</caption>
        <thead>
          <tr>
            <th scope="col">Category</th>
            <th scope="col">Why it is handled</th>
            <th scope="col">Storage &amp; retention</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Email inquiries</th>
            <td>To reply when you write to us</td>
            <td>Kept only as long as needed to handle your message or until you request deletion</td>
          </tr>
          <tr>
            <th scope="row">Browser preferences (<code>flutrack-theme</code>, <code>flutrack-state</code>, <code>flutrack-consent</code>)</th>
            <td>Remembering theme, selected state and your storage consent choice</td>
            <td>Stored only in your own browser's <code>localStorage</code> until you clear site data or withdraw</td>
          </tr>
          <tr>
            <th scope="row">Edge HTTP metadata &amp; sanitized CSP telemetry (<code>/api/csp-report</code> logs allowlisted directive + origin/path only, no query/fragment/sample)</th>
            <td>Serving pages, Markdown mirrors and <code>/api/area</code>, TLS, CSP monitoring and abuse prevention via Cloudflare</td>
            <td>No FluTrack application visitor log table; Cloudflare platform log &amp; shared AEO path-only telemetry retention governed by Cloudflare/account settings (<strong>unknown</strong> in repo)</td>
          </tr>
          <tr>
            <th scope="row">County lookup (<code>GET /api/area</code>)</th>
            <td>Returning CDC state/county figures for an explicit 5-digit U.S. ZIP code (no blank-ZIP IP fallback)</td>
            <td>No D1/KV lookup row written; all JSON, HTML and 4xx error responses carry <code>Cache-Control: private, no-store</code>, <code>no-referrer</code> and <code>noindex</code>; service worker bypasses <code>/api/*</code>, query URLs and private/no-store/error responses</td>
          </tr>
          <tr>
            <th scope="row">Hero “Use my location” (<code>geo.fcc.gov</code>)</th>
            <td>Resolving browser coordinates to a two-letter U.S. state on tap</td>
            <td>Coordinates sent directly to FCC (never to FluTrack; FCC retention <strong>unknown</strong>); two-letter state saved only in local <code>flutrack-state</code></td>
          </tr>
          <tr>
            <th scope="row">Aggregate analytics (Cloudflare Web Analytics; Google Analytics 4 only with consent on public pages)</th>
            <td>Measuring aggregate public page traffic (first-party <code>analytics.js</code> suppresses GA4 on lookup/error routes and configures query-free <code>page_location</code>; consented <code>gtag.js</code> executes under Google's runtime)</td>
            <td>No FluTrack visitor profile; Cloudflare &amp; GA4 property retention windows governed by provider settings (<strong>unknown</strong> in repo)</td>
          </tr>
          <tr>
            <th scope="row">Symptom reports (pseudonymized rows &amp; anonymous county totals)</th>
            <td>Optional community counts shown separately from CDC data if enabled</td>
            <td>${
              reportingOpen
                ? 'Pseudonymized raw rows purged after 90 days by daily maintenance Worker; daily salts deleted after day rollover; anonymous daily county counts kept'
                : 'Currently disabled in preview &amp; production (FEATURE_REPORT=false; HTTP 503); if enabled, 90-day purge for pseudonymized raw rows and anonymous daily county counts kept (see consumer health data notice)'
            }</td>
          </tr>
        </tbody>
      </table>
    </div>

    <h2>Cookies and browser storage</h2>
    <p>FluTrack itself sets <strong>no cookies</strong> when you browse or look up an area. Depending on which controls you use, the site stores up to ${
      reportingOpen ? 'four' : 'three active'
    } first-party entries in your browser's <code>localStorage</code>, which stay on your device and are never transmitted in our requests:</p>
    <ul>
      <li><code>flutrack-theme</code> — set only if you switch the light/dark theme control.</li>
      <li><code>flutrack-state</code> — set when you change the state picker or tap “Use my location”, so the picker reopens on that state. (“Check your area” does not write to <code>flutrack-state</code>.)</li>
      <li><code>flutrack-consent</code> — records your analytics/advertising storage choice (or an automatic rejection when your browser sends Global Privacy Control).</li>
      <li><code>ff_last_report</code> — ${
        reportingOpen
          ? 'set only after an accepted symptom report; holds just a timestamp to limit reports to one per device per 7 days.'
          : 'dormant while symptom reporting is closed (never set today; used for a 7-day per-device limit only when reporting is open).'
      }</li>
    </ul>
    <p>If — and only if — you grant analytics storage on <a href="/consent/">/consent/</a> or the consent banner, Google Analytics 4 loads and sets first-party <code>_ga</code> and <code>_ga_*</code> cookies. Withdrawing or rejecting consent on <a href="/consent/">/consent/</a> expires those local cookies and disables GA4.</p>

    <h2>Advertising and affiliate holds</h2>
    <p><strong>FluTrack currently serves no advertising and carries no active affiliate product links.</strong> Reserved ad and season-kit slots ship empty and collapsed, and zero advertising scripts or cookies run on any page. If display advertising or affiliate links are enabled in the future, non-essential advertising storage will remain denied by default behind our <a href="/consent/">privacy choices</a> gate, commercial links will follow our <a href="/affiliate-disclosure/">affiliate disclosure</a>, and neither advertisers nor merchants will ever influence CDC-derived readings.</p>

    <h2>Processors and external services</h2>
    <p>Every external entity involved in serving or measuring FluTrack — and whether each integration is live or dormant today — is generated from the same processor register published at <a href="/vendors/">/vendors/</a>:</p>
    <ul>
      ${processorList}
    </ul>
    <p>Notice how CDC surveillance data reaches your screen: pages ship with pre-rendered CDC figures in <code>/data/snapshot.json</code>, <code>/api/area</code> reads cached state and county CDC documents from Cloudflare KV/D1 (pulling a missing state server-to-server from <code>data.cdc.gov</code> without visitor identifiers), and browser refreshes when a snapshot is 13 or more days old read our first-party Cloudflare mirror at <code>ingest.oakandmain.dev</code> rather than sending your browser directly to <code>data.cdc.gov</code>.</p>

    <h2>How long information is kept</h2>
    <p>We state exact retention windows where our own code controls them and mark provider-controlled windows honestly when they are not configured in this repository:</p>
    <ul>
      <li><strong>Email messages:</strong> kept only as long as needed to answer and resolve your inquiry, or until you ask us to delete them.</li>
      <li><strong>County lookups (<code>GET /api/area</code>):</strong> zero database lookup rows written by application code; every JSON, HTML, and 4xx error response carries <code>Cache-Control: private, no-store</code>, and FluTrack's service worker bypasses <code>/api/*</code> and all query-bearing URLs and refuses to store <code>private</code>, <code>no-store</code>, or non-200 responses. When a returning browser activates an updated service worker, older <code>flutrack-*</code> Cache Storage buckets on that browser are deleted (inactive devices that do not reload the site and historic CDN edge caches or logs are not modified by service-worker activation).</li>
      <li><strong>Cloudflare edge/observability logs, shared AEO path-only telemetry, Cloudflare Web Analytics, Google Analytics 4, FCC geocoder and CDC upstream logs:</strong> governed by each provider's platform or account settings; exact retention durations are not configured in this repository and therefore remain <strong>unknown</strong> from source configuration.</li>
      <li><strong>Symptom reports (${reportingOpen ? 'active' : 'currently disabled via FEATURE_REPORT=false'}):</strong> while disabled in preview and production, <code>POST /api/report</code> rejects submissions with HTTP 503 before touching D1 or KV (production D1 tables were not queried during offline verification). If enabled with the daily maintenance cron active, pseudonymized raw rows are designed to be deleted after 90 days, daily IP-hashing salts deleted after UTC day rollover (with a 48-hour KV TTL backstop), rate-limit counters expired within 1–25 hours, and anonymous daily county totals retained.</li>
    </ul>

    <h2>Children's privacy</h2>
    <p>FluTrack is a general-audience public-health data utility and is not directed to children under 13. We do not knowingly collect personal information from children under 13. If you believe a child has sent us personal information, contact ${rightsLink} and we will delete it.</p>

    <h2>Your privacy rights</h2>
    <p>You can email ${rightsLink} at any time to request access to, correction of, or deletion of personal information we hold (such as an email thread), or to ask questions about our data practices. Depending on where you live — including under California law (CCPA/CPRA), other U.S. state privacy laws, or the EU/UK GDPR — you may have rights to know, access, correct, delete, or opt out of certain processing, without discrimination. <strong>We do not sell personal information and we do not share personal information for cross-context behavioral advertising.</strong> We honor Global Privacy Control signals automatically. Where the GDPR applies, our lawful bases are consent (for Google Analytics 4, tapping “Use my location”, and optional symptom reports when open) and legitimate interest (for serving and securing the site and cookieless aggregate measurement).</p>

    <h2>International visitors and data transfers</h2>
    <p>FluTrack covers U.S. respiratory surveillance and is operated from the United States. Read-only county lookups on <code>GET /api/area</code> require an explicit 5-digit U.S. ZIP code and do not read visitor IP geolocation (missing or malformed ZIP inputs return HTTP 422 <code>bad_zip</code> with <code>Cache-Control: private, no-store</code> and no stored record; if symptom reporting is opened in the future, non-U.S. report submissions return HTTP 403 <code>us_only</code> without storing a record). Information processed when you visit from outside the United States is handled in the United States and on Cloudflare's global edge network.</p>

    <h2>Changes to this policy</h2>
    <p>When we change how FluTrack handles data, we update this page and its “Last updated” date so the policy continues to match the deployed code.</p>

    <h2>Contact us</h2>
    <p>${escapeHtml(site.publisher.legalName)}${addressLine ? ` · ${escapeHtml(addressLine)}` : ''} · Privacy requests: ${rightsLink} · General inquiries: <a href="mailto:${generalEmail}">${generalEmail}</a>.</p>

    <div class="callout callout--warn" role="note">
      <p class="callout__title">${icon('clock')} Not medical advice</p>
      <p>${escapeHtml(disclaimers.notMedical)}</p>
    </div>
  `,
    { updated: revisedLabel('/privacy/') }
  )}
  `;

  return {
    title: 'Privacy Policy',
    description:
      'How FluTrack handles data: no accounts, analytics cookies off until you consent, county lookup caching and network disclosure, dormant symptom reporting, and your privacy rights.',
    path: '/privacy/',
    lastmod: revisedOn('/privacy/'),
    body,
    changefreq: 'yearly',
    priority: 0.3,
    noindex: false,
    jsonld: [breadcrumbLd(crumbs)],
  };
}

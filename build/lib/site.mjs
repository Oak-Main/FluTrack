// ---------------------------------------------------------------------------
// Global site configuration — single source of truth for metadata, used by the
// build pipeline (SEO tags, sitemap, structured data) and injected into pages.
//
// This module used to have a twin. build/lib/site-main.mjs carried the richer
// publisher record — legal entity, postal address, jurisdiction and verified
// mailboxes — plus postalAddressLine(), hasPublisherEmail(), contactHref(),
// privacyEmail(), processors and SIGNALS. But the BUILD PIPELINE imported the
// other one: build.mjs, layout.mjs, partials.mjs, seo.mjs and rasterize.mjs all
// read site.mjs, and only four content pages read site-main.mjs. So everything
// the richer module added was unreachable from the pages that needed it, and the
// two disagreed about the publisher's contact address — the site published both.
// They are merged here. There is one config module.
// ---------------------------------------------------------------------------

export const site = {
  name: 'FluTrack',
  tagline: 'Dated flu, RSV & COVID surveillance in plain English',
  // Production origin. Override at build time with SITE_ORIGIN env var.
  origin: process.env.SITE_ORIGIN || 'https://flufollower.com',
  locale: 'en_US',
  themeColor: '#0b7285',
  // Descriptions used across meta tags / structured data.
  // Kept ≤155 chars so it is not truncated as the home-page meta / OG description.
  description:
    'A combined respiratory index for your state: dated flu, RSV and COVID-19 ' +
    'surveillance, trends and coverage from public CDC data.',
  shortDescription:
    'A combined state respiratory index for flu, RSV and COVID-19, ' +
    'with dated public CDC surveillance and coverage limits.',
  // Publisher / contact — E-E-A-T transparency signals.
  //
  // A health-adjacent (YMYL) site needs an accountable publisher, not just a
  // brand. `legalName` is the entity that answers for the content; `editorRole`
  // is the named role that maintains the index method. Both are rendered in the
  // /about/ accountability block and in the Organization JSON-LD.
  publisher: {
    name: 'FluTrack',
    // The registered entity that answers for this content. Previously recorded
    // here as "Oak & Main LLC", which is not the entity's legal name.
    legalName: 'Oak and Main Developers LLC',
    // A verifiable postal address is not decoration on a health-adjacent,
    // ad-supported site. It is what makes the publisher a real, locatable
    // entity for an E-E-A-T assessment.
    address: {
      street: '1223 Cleveland Ave, Suite 200',
      locality: 'San Diego',
      region: 'CA',
      postalCode: '92103',
      country: 'US',
    },
    // Operating jurisdiction, used for the governing-law clause in /terms/ and
    // for the California-specific privacy rights in /privacy/.
    jurisdiction: 'California',
    // A named ROLE, deliberately not an individual. It must stay reachable:
    // whoever holds it answers mail at `email` below.
    editorRole: 'responsible editor',
    // Live mailboxes (Cloudflare Email Routing → central inbox). Every one of
    // these is verified to deliver; see the note on hasPublisherEmail().
    email: 'hello@flufollower.com',
    privacyEmail: 'admin@oakandmain.dev',
    securityEmail: 'security@flufollower.com',
    // Editorial responsibility statement shown in the footer / about page.
    role: 'Independent data-visualization utility',
  },
  // FluTrack is health-ADJACENT, never health advice. Nothing on the site is
  // reviewed by a clinician, and the accountability block says so in as many
  // words. Flip this only when a named, qualified reviewer is actually listed —
  // implying medical review that does not exist is the failure mode this guards.
  medicallyReviewed: false,
  social: {
    twitter: '@flutrack',
  },
  // GA4 measurement ID for this site. It is emitted in every page's <head>
  // (build/lib/layout.mjs) and read by src/scripts/analytics.js, which registers
  // GA4 with the consent gate — gtag.js never loads until analytics is granted.
  // Zaraz-only delivery of this ID records nothing, so it must be in-page.
  analytics: {
    ga4MeasurementId: 'G-65H1FJWYLR',
  },
  // Ad network publisher ID. While this is empty, adSlot() marks every slot
  // data-empty="true": the collapse rules in src/styles/main.css reduce it to
  // zero height, drop the hatching and hide the label, and the slot stops
  // advertising itself as a landmark. So a reserved integration boundary never
  // renders as an empty box captioned "Advertisement".
  ads: {
    publisherId: '',
  },
  // Cloudflare Turnstile — the bot check on the symptom-report form. The site
  // key is public and belongs here (or in TURNSTILE_SITE_KEY at build time);
  // the secret is a Pages secret, TURNSTILE_SECRET. While the key is empty the
  // report half of the home widget renders as "opens soon" and /api/report
  // stays closed, while "Check your area" works as normal.
  turnstile: {
    siteKey: process.env.TURNSTILE_SITE_KEY || '',
  },
  // Rollback switch, mirrored by FEATURE_REPORT in wrangler.toml [vars] and
  // [env.production.vars]: fails closed ("false") unless explicitly set to "true".
  features: {
    report: String(process.env.FEATURE_REPORT ?? 'false').toLowerCase() === 'true',
  },
  // The CDC data cadence, surfaced in the UI to set expectations honestly.
  dataCadence: 'Weekly (CDC surveillance systems publish on Fridays)',
  // Content/legal-page revision date (for sitemap <lastmod>). Bump when copy changes.
  contentUpdated: '2026-08-29',
  // First-publication date for the state reports. Fixed on purpose: JSON-LD
  // datePublished must not move with the CDC data week, or every rebuild claims
  // the pages are newly published rather than newly updated.
  contentPublished: '2026-07-19',
  // Season framing — 2026–2027 respiratory season (MMWR Week 40 → Week 20).
  season: {
    label: '2026–2027 respiratory season',
    startsISO: '2026-10-04', // MMWR Week 40
    endsISO: '2027-05-22', //   MMWR Week 20
  },
};

/**
 * The publisher's postal address as a single line, for prose and for the
 * CAN-SPAM footer of any commercial email. Returns null when not configured, so
 * nothing ever renders a half-built address.
 */
export function postalAddressLine() {
  const a = site.publisher.address;
  if (!a || !a.street || !a.locality || !a.region || !a.postalCode) return null;
  return `${a.street}, ${a.locality}, ${a.region} ${a.postalCode}`;
}

/**
 * True only when a real, routable publisher mailbox is configured.
 * RFC-2606 reserved TLDs (.example / .invalid / .test / .localhost) never resolve.
 *
 * This started life as a guard against shipping `hello@flutrack.example`. The
 * addresses are real now, but the guard stays: it is what stops a future config
 * edit from quietly publishing a dead contact route on a health site, and
 * build/check.mjs fails the build on any reserved-TLD address in the output.
 */
export function hasPublisherEmail(candidate = site.publisher.email) {
  const e = candidate;
  return Boolean(e) && !/\.(example|invalid|test|localhost)$/i.test(e);
}

/** The contact route to advertise: a real mailbox if configured, else the form. */
export function contactHref() {
  return hasPublisherEmail() ? `mailto:${site.publisher.email}` : '/contact/';
}

/**
 * The address for privacy rights requests (access / correction / deletion).
 * Falls back to the general mailbox, then to the contact form, so the policy
 * never promises a route that does not exist.
 */
export function privacyEmail() {
  const e = site.publisher.privacyEmail || site.publisher.email;
  return e && !/\.(example|invalid|test|localhost)$/i.test(e) ? e : null;
}

/**
 * Processor register — every third party that touches a visitor's data, named
 * by legal entity. This is the single source for the privacy policy's
 * third-party section AND the machine-readable register at /vendors/, so the
 * two cannot drift apart: describing a vendor by role in one place and by brand
 * in another is exactly how a policy stops matching the deployment.
 *
 * `consentClass` drives the consent gate:
 *   'essential'  — no storage on the visitor's device, no consent gate.
 *   'analytics'  — gated where consent is required.
 *   'advertising'— gated where consent is required.
 * `status` is honest about what is actually live today.
 */
export const processors = [
  {
    key: 'cloudflare-hosting',
    vendor: 'Cloudflare, Inc.',
    service: 'Site hosting, CDN, Pages Functions, Markdown mirror worker and edge security (Cloudflare Pages & Workers)',
    purpose: 'Serving static pages, public Markdown mirrors (*.md and /llms.txt), the first-party CDC feed mirror (ingest.oakandmain.dev), /api/area explicit-ZIP county lookups and /api/csp-report; TLS, HTTP caching, security and abuse prevention',
    basis: 'Legitimate interest (operating and securing the service)',
    dataCategories:
      'Edge HTTP request metadata: IP address, request timestamp, requested URL (including ?zip= when an explicit 5-digit U.S. ZIP code is submitted to /api/area), HTTP headers (user-agent, Accept, Referer where sent), and standard Cloudflare edge connection metadata (request.cf; GET /api/area does not read request.cf or derive location from IP); path-only AI crawler / Markdown negotiation telemetry on the shared edge Markdown worker (hostname, pathname without query string, AI user-agent family or AI referrer hostname, and HTTP status — no IP address, cookies or ?zip= query string); sanitized CSP violation telemetry on /api/csp-report (allowlisted directive name plus origin and bounded pathname only — query strings, URL fragments, credentials, raw script samples, IP addresses, user-agents and cookies are excluded by application code)',
    retention:
      'FluTrack application code writes no visitor request log table; Cloudflare edge, Workers observability and shared AEO D1 telemetry retention windows are governed by Cloudflare account/platform settings (exact duration not configured in this repository — UNKNOWN). Every GET /api/area response (200 JSON, 200 HTML and 4xx JSON/HTML errors) as well as /404.html and /offline.html carries Cache-Control: private, no-store, Referrer-Policy: no-referrer and X-Robots-Tag: noindex. FluTrack’s service worker (/sw.js) bypasses /api/* and all query-bearing URLs (including accidental ?zip= navigations), refuses to cache non-200 or private/no-store responses, and deletes older flutrack-* Cache Storage buckets when an active returning browser activates a new release (without affecting inactive devices or historic edge caches/logs)',
    deletionPath: 'admin@oakandmain.dev (FluTrack application code stores no visitor request log table to retrieve or erase)',
    consentClass: 'essential',
    status: 'Live',
    docs: 'https://www.cloudflare.com/privacypolicy/',
  },
  {
    key: 'cloudflare-analytics',
    vendor: 'Cloudflare, Inc.',
    service: 'Cloudflare Web Analytics',
    purpose: 'Aggregate page performance and visit measurement on public indexable pages',
    basis:
      'Legitimate interest — cookieless and storage-free, so it sets nothing on your device',
    dataCategories: 'Public page URL, referrer (suppressed from /api/area lookup pages and /404.html and /offline.html error pages via Referrer-Policy: no-referrer), coarse device/browser class, performance timings; blocked by Content-Security-Policy on /api/area HTML and non-indexable error/offline pages',
    retention: 'Aggregate metrics in Cloudflare Web Analytics; Cloudflare’s underlying retention window is governed by Cloudflare account settings (exact duration not configured in this repository — UNKNOWN); no visitor-level profile is created by FluTrack',
    deletionPath: 'No visitor-level record is held by FluTrack to delete',
    consentClass: 'analytics',
    status: 'Live (cookieless edge beacon on public indexable pages in production)',
    docs: 'https://www.cloudflare.com/web-analytics/',
  },
  {
    key: 'google-analytics',
    vendor: 'Google LLC',
    service: 'Google Analytics 4',
    purpose: 'Aggregate traffic measurement on public indexable pages (pages viewed, approximate location, device type)',
    basis: 'Consent — loads only after you allow analytics storage; Global Privacy Control is honored as a rejection',
    dataCategories:
      'First-party analytics.js suppresses GA4 on /api/* and non-indexable error/offline routes and configures gtag("config", "G-65H1FJWYLR", …) with a query-free page_location (origin + pathname) and sanitized page_referrer (stripping query strings, fragments and lookup/error paths); once external gtag.js loads after consent, Google’s script executes in your browser, sets _ga and _ga_* cookies (disabled and expired locally if you reject or withdraw on /consent/), and sends standard HTTPS request metadata (including IP address and browser headers) and Google-collected client parameters to Google LLC (live outbound Google /g/collect payloads are governed by Google’s runtime script and were not exercised against Google servers in offline verification)',
    retention: 'Governed by Google LLC and the Google Analytics 4 property setting (exact property retention duration not configured in this repository — UNKNOWN)',
    deletionPath: 'Reject or withdraw on /consent/ (clears local _ga cookies), use https://tools.google.com/dlpage/gaoptout, or email admin@oakandmain.dev',
    consentClass: 'analytics',
    status: 'Live — only after analytics consent on public indexable pages',
    docs: 'https://policies.google.com/privacy',
  },
  {
    key: 'cloudflare-turnstile',
    vendor: 'Cloudflare, Inc.',
    service: 'Cloudflare Turnstile (bot check for the symptom-report form)',
    purpose: 'Confirming an optional symptom report is sent by a person rather than a bot (only if symptom reporting is enabled in a future release)',
    basis: 'Legitimate interest (abuse prevention); loads only when symptom reporting is enabled and you consent on or submit the report form',
    dataCategories: 'Currently disabled (FEATURE_REPORT=false in preview and production, and no Turnstile site key configured): no Turnstile script or frame loads. If enabled in a future release: browser/device challenge signals and IP address processed by Cloudflare; FluTrack receives only pass/fail',
    retention: 'Disabled (not loaded while symptom reporting is off); if enabled, governed by Cloudflare Turnstile retention settings (UNKNOWN from repository configuration), and nothing from the check is stored in a report row',
    deletionPath: 'admin@oakandmain.dev',
    consentClass: 'essential',
    status: Boolean(site.turnstile.siteKey) && site.features.report ? 'Live — only when you consent on or submit the report form' : 'Disabled — symptom reporting is off (FEATURE_REPORT=false)',
    docs: 'https://www.cloudflare.com/turnstile-privacy-policy/',
  },
  {
    key: 'cloudflare-d1',
    vendor: 'Cloudflare, Inc.',
    service: 'Cloudflare D1 database and Workers KV',
    purpose: 'Caching public-domain CDC surveillance snapshots by state and county in production (active; unbound in preview deployments); designed to store pseudonymized individual symptom submissions and anonymous daily county aggregate counts only if symptom reporting is enabled (currently disabled via FEATURE_REPORT=false in preview and production)',
    basis: 'Legitimate interest for public CDC data cache; explicit per-report consent checkbox (never pre-ticked) if symptom reporting is enabled',
    dataCategories:
      'Active code path today: public CDC surveillance series and ingest status receipts (GET /api/area writes no lookup rows, and POST /api/report rejects submissions with HTTP 503 reporting_paused while FEATURE_REPORT=false). If symptom reporting is enabled in a future release: pseudonymized raw report rows (symptoms ticked, optional age band / vaccination / test / household answers, county, state, ZIP3 only where population exceeds 20,000, UTC calendar day and ISO week, and a daily-salted SHA-256 IP hash ip_hash for rate limiting — no name, email, raw IP or 5-digit ZIP) plus anonymous daily county aggregate totals (counts only, suppressed below 5 reports)',
    retention: 'Public CDC KV cache entries carry an 8-day TTL (D1 retains last-good public CDC snapshots). Symptom reporting is disabled in both preview and production (FEATURE_REPORT=false; production D1 tables are not queried by this repository’s offline verification); if enabled with the daily maintenance Worker active, pseudonymized raw report rows are designed to be purged after 90 days, daily hashing salts deleted after UTC day rollover (48-hour KV TTL backstop), rate-limit/burst counters expired within 1–25 hours, and anonymous daily county totals retained',
    deletionPath: 'GET /api/area writes no lookup rows; see /consumer-health-data-privacy/ and admin@oakandmain.dev',
    consentClass: 'essential',
    status: Boolean(site.turnstile.siteKey) && site.features.report ? 'Live (CDC cache and pseudonymized symptom reports)' : 'Live for public CDC data cache only — symptom reporting is disabled (FEATURE_REPORT=false)',
    docs: 'https://www.cloudflare.com/privacypolicy/',
  },
  {
    key: 'fcc-geocoder',
    vendor: 'U.S. Federal Communications Commission',
    service: 'Area API geocoder (geo.fcc.gov)',
    purpose: 'Resolving the hero “Use my location” button to a U.S. state, on tap only',
    basis: 'Consent (you tap “Use my location” and grant browser geolocation permission)',
    dataCategories: 'Browser geolocation coordinates (latitude and longitude) and standard HTTPS request metadata sent directly from your browser to geo.fcc.gov once on tap; FluTrack never receives the coordinates and stores only the resulting two-letter state code in your browser’s localStorage (flutrack-state)',
    retention: 'Not stored on FluTrack servers; FCC request logging and retention are governed by the FCC privacy policy (UNKNOWN to FluTrack)',
    deletionPath: 'Clear flutrack-state in your browser’s site data; FluTrack holds no server record',
    consentClass: 'essential',
    status: 'Live — on tap only',
    docs: 'https://www.fcc.gov/privacy-policy',
  },
  {
    key: 'cdc-socrata',
    vendor: 'U.S. Centers for Disease Control and Prevention',
    service: 'Public surveillance feeds (data.cdc.gov and cdc.gov)',
    purpose: 'Upstream source of public-domain U.S. respiratory surveillance datasets (NSSP, NWSS, NHSN, CFA Rt)',
    basis: 'Legitimate interest (publishing public-domain health surveillance figures)',
    dataCategories: 'Server-to-server pulls by FluTrack’s build, Cloudflare ingest Worker and on-demand state cache refresh on /api/area send FluTrack’s server request metadata, not visitor identifiers. Browser visits read FluTrack’s pre-built /data/snapshot.json (or FluTrack’s first-party Cloudflare feed mirror ingest.oakandmain.dev when a snapshot is 13 or more days old)',
    retention: 'Public surveillance data only; CDC’s own server log retention for server-to-server pulls is governed by the CDC (UNKNOWN to FluTrack)',
    deletionPath: 'No visitor personal data is sent by FluTrack to data.cdc.gov',
    consentClass: 'essential',
    status: 'Live (server-side / cached feeds)',
    docs: 'https://www.cdc.gov/other/privacy.html',
  },
];

/**
 * The implemented live CDC signals, with the model's unavailable input stated.
 *
 * The model retains four weights, but NREVSS has no live adapter. The wording
 * must distinguish supported sample inputs from actual live contributors.
 *
 * `withSystems` names the surveillance system behind each signal (use where the
 * text is about provenance); `plain` is the same list in running prose.
 */
export const SIGNALS = {
  withSystems:
    'emergency-department visits (NSSP), the Acute Respiratory Illness ' +
    'activity level (NSSP) and wastewater viral activity (NWSS); laboratory ' +
    'test positivity (NREVSS) is unavailable live and modeled only in illustrative samples',
  plain:
    'emergency-department visits, the Acute Respiratory Illness activity ' +
    'level and wastewater viral activity; laboratory test positivity is unavailable live and modeled only in illustrative samples',
};

// The disclaimer text is referenced in many places; keep it centralized so the
// legal wording stays identical everywhere it appears.
export const disclaimers = {
  short: 'For general information only — not medical advice.',
  notAffiliated:
    'FluTrack is an independent project and is not affiliated with, endorsed ' +
    'by, or sponsored by the Centers for Disease Control and Prevention (CDC) ' +
    'or any government agency.',
  notMedical:
    'The information on FluTrack is provided for general informational purposes ' +
    'only and is not a substitute for professional medical advice, diagnosis, ' +
    'or treatment. Always seek the advice of a qualified health provider with ' +
    'any questions you may have regarding a medical condition.',
  trendNotLive:
    'Surveillance data is reported with an inherent lag of roughly one to two ' +
    'weeks. FluTrack shows directional trends, not a real-time case count.',
  // Rendered immediately before every commercial link. Verbatim from the audit.
  affiliate:
    'Affiliate link — FluTrack may earn a commission if you buy through this ' +
    'link, at no extra cost to you. This does not affect our data or editorial ' +
    'content.',
  // The cached/offline freshness boundary. Verbatim from the audit; the
  // `[timestamp]` slot is filled at render time with the real snapshot date.
  // The cached/offline freshness notice lives in src/scripts/render.js
  // (cachedNotice), because that function is shared by the build and the
  // browser and cannot import this module. A second copy used to sit here,
  // unused, and drifted: it called the bundled artifact the "last verified
  // snapshot", which described deterministic sample data as real surveillance.
};

// Season-kit affiliate module — the ONLY copy it needs, shared by all 51 state
// pages. Four strings total, not four per page.
//
// The module is all-or-nothing: partials.seasonKitModule() renders it only when
// the title and all three products are non-empty. With any one blank it emits
// nothing at all — no container, no heading, no reserved space — so an unfilled
// slot can never reach a visitor. build/check.mjs independently fails the build
// on any placeholder token that does reach the emitted HTML.
export const seasonKit = {
  title: '',
  products: ['', '', ''],
};

import { escapeHtml } from '../../../src/scripts/util.js';
import { icon } from '../../../src/scripts/icons.js';
import { pageHeader, prose, revisedOn, revisedLabel } from '../../lib/partials.mjs';
import { breadcrumbLd } from '../../lib/seo.mjs';
import { privacyEmail, contactHref } from '../../lib/site.mjs';

/**
 * /consumer-health-data-privacy/ — the separate consumer health data privacy
 * notice that Washington's My Health My Data Act (RCW 19.373) and similar laws
 * in Nevada and Connecticut expect to be linked prominently from the home page.
 * It covers ONLY the "Report how you feel" feature; everything else is in
 * /privacy/. Every statement here must stay true to the code:
 *   src/scripts/report-schema.js  (what a report can contain)
 *   functions/api/report.js       (what is stored, and how)
 *   src/server/community.js       (what is ever shown back)
 *   workers/ingest/src/maintenance.js (90-day deletion, salt rotation)
 */
export default function consumerHealthDataPrivacy(ctx) {
  const { site, disclaimers } = ctx;
  const email = privacyEmail();
  const mail = email ? `<a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a>` : `<a href="${contactHref()}">our contact page</a>`;
  const reportingOpen = Boolean(site.turnstile?.siteKey) && site.features?.report === true;
  const path = '/consumer-health-data-privacy/';
  const crumbs = [
    { name: 'Home', path: '/' },
    { name: 'Consumer health data privacy', path },
  ];

  const body = `
  ${pageHeader({
    title: 'Consumer health data privacy notice',
    lede: reportingOpen
      ? 'How FluTrack handles optional symptom submissions on the home page — distinguishing pseudonymized individual report rows from anonymous county totals, what we never collect, and for how long.'
      : 'Symptom reporting is currently disabled on FluTrack. This notice documents how pseudonymized symptom submissions and anonymous county totals are designed to work before and if reporting is enabled.',
  })}

  ${prose(
    `
    <div class="callout">
      <p class="callout__title">${icon('check')} The short version</p>
      <p class="text-secondary">${
        reportingOpen
          ? 'A '
          : '<strong>Symptom reporting is disabled right now in both production and preview (<code>FEATURE_REPORT=false</code>):</strong> no symptom form is rendered on the home page, and <code>POST /api/report</code> rejects submissions immediately with HTTP 503 (<code>reporting_paused</code>) before reading or writing D1 or Workers KV. If enabled in a future release, an individual '
      }symptom submission is stored as a <strong>pseudonymized</strong> event-level row (ticked symptoms, optional categorical answers, county, state, ZIP3 only where population exceeds 20,000, calendar day/week, and a daily-salted SHA-256 IP hash for rate limiting — never your name, email, exact location, raw IP address or full 5-digit ZIP code) and purged after 90 days. Publicly, reports appear only as <strong>anonymous aggregate county counts</strong> (never below five), and are never shared or sold.</p>
    </div>

    ${reportingOpen ? '' : '<p><strong>Current deployment status: disabled (<code>FEATURE_REPORT=false</code>).</strong> Symptom reporting is explicitly switched off in both preview and production configurations (and preview deployments do not bind production D1 or Workers KV). Until Cloudflare Turnstile, the daily maintenance schedule and pre-launch legal counsel review are completed, no symptom form is rendered and <code>POST /api/report</code> rejects all requests with HTTP 503 (production D1 tables were not queried during offline privacy verification). This notice describes the exact schema and safeguards in the codebase for if and when reporting is enabled.</p>\n    '}<p>This notice covers the “Report how you feel” feature on ${escapeHtml(site.origin.replace(/^https?:\/\//, ''))}. Symptom submissions constitute <strong>consumer health data</strong> under laws such as Washington's My Health My Data Act (RCW 19.373), Nevada's SB 370 and Connecticut's consumer health data provisions, so we describe them separately from our general <a href="/privacy/">Privacy Policy</a>. FluTrack is not a health-care provider, and HIPAA does not apply to it. Sending a report is entirely optional: you can use “Check your area” with an explicit 5-digit U.S. ZIP code without submitting a symptom report (read-only county lookups perform no implicit IP-location fallback, write no lookup rows, mark all JSON/HTML/error responses <code>Cache-Control: private, no-store</code>, and are covered alongside standard Cloudflare edge HTTP handling in our <a href="/privacy/">Privacy Policy</a>).</p>

    <h2>What we collect when you send a report</h2>
    <div class="table-wrap">
      <table>
        <thead><tr><th scope="col">Collected</th><th scope="col">Detail</th></tr></thead>
        <tbody>
          <tr><th scope="row">How you feel</th><td>“Fine” or “sick”</td></tr>
          <tr><th scope="row">Symptoms</th><td>Only the boxes you tick: fever of 100°F or higher, cough, sore throat, body aches, fatigue, congestion, headache, chills, nausea/vomiting/diarrhea, loss of taste or smell, shortness of breath — and roughly when they started</td></tr>
          <tr><th scope="row">Optional answers</th><td>Age band (0–4, 5–17, 18–49, 50–64, 65+), whether you had a flu shot this season, whether you took a test and its result, and how many others at home are sick</td></tr>
          <tr><th scope="row">Area</th><td>Your county and state. If your three-digit ZIP area has more than 20,000 people, its first three digits</td></tr>
          <tr><th scope="row">Time</th><td>The calendar day and week of the report — no time of day</td></tr>
          <tr><th scope="row">Abuse check</th><td>A one-way scrambled code made from your IP address and a random value that changes every day and is then deleted. It lets us limit reports to a few per day; it cannot be turned back into your IP address, and tomorrow the same connection produces a different code</td></tr>
        </tbody>
      </table>
    </div>

    <h2>What we never collect</h2>
    <ul>
      <li>Your name, email address, phone number, date of birth or any account — there are no accounts.</li>
      <li>Your exact location, GPS coordinates, street address or full five-digit ZIP code. If you enter a five-digit ZIP code on a report, it is used once to resolve your county and is never stored in our report database (standard Cloudflare edge HTTP handling is described in our <a href="/privacy/">Privacy Policy</a>).</li>
      <li>Your raw IP address in our database. When reporting is open, the IP address on the submission request is processed in memory at Cloudflare's edge to verify Turnstile and compute the daily-salted hash above, and is never written to our report tables.</li>
      <li>Any free text. The form has no text box for symptoms or comments.</li>
    </ul>

    <h2>Why we collect it</h2>
    <p>For one purpose only: to publish an <strong>aggregate</strong> community signal — how many people in a county reported this week, and what share described flu-like illness — alongside the CDC's official data. Community reports are self-reported and unverified. They never change the CDC-based level we show, and we never describe them as an outbreak.</p>

    <h2>How reports are shown</h2>
    <ul>
      <li>Fewer than <strong>5</strong> reports in a county for the week: nothing is shown except that there are fewer than five.</li>
      <li>5 to 19 reports: the number of reports, marked as too few to compare.</li>
      <li>20 or more: the share of reports meeting the CDC's influenza-like-illness definition (fever plus cough or sore throat).</li>
      <li>“Elevated community reports” appears only with at least 30 reports and a share at least twice the area's usual level.</li>
    </ul>
    <p>Counts are recalculated once a day, so no single report changes what anyone sees the moment it is sent. Reports flagged by our automated abuse checks are excluded.</p>

    <h2>Who we share it with</h2>
    <p><strong>No one, and we never sell it.</strong> Symptom reports are not shared with, sold to, or made available to advertisers, analytics companies, data brokers or any other third party, and they are never used for advertising or to target ads. They are not sent to Google Analytics or any other analytics tool.</p>
    <p>The only company that handles the data is our infrastructure provider, <strong>Cloudflare, Inc.</strong>, as a processor acting on our instructions: it hosts the site, stores reports in its D1 database and Workers KV, and runs <strong>Cloudflare Turnstile</strong>, a privacy-preserving check that the form is being used by a person rather than a bot. Turnstile does not use cookies for advertising and runs only once you start using the report form. The full list of processors is on our <a href="/vendors/">vendors page</a>.</p>

    <h2>How long we keep it (pseudonymized rows vs. anonymous aggregates)</h2>
    <ul>
      <li><strong>While reporting is disabled (<code>FEATURE_REPORT=false</code>):</strong> no symptom form is rendered and <code>POST /api/report</code> rejects submissions with HTTP 503 before touching D1 or Workers KV (production D1 tables were not queried during offline verification).</li>
      <li><strong>Pseudonymized individual report rows (if enabled):</strong> event-level rows carry categorical answers, county/state/eligible ZIP3, UTC day/week and the daily-salted <code>ip_hash</code> (not direct personal identifiers, but still individual event rows rather than anonymous aggregates); designed to be deleted automatically after <strong>90 days</strong> by our daily maintenance Worker (<code>0 8 * * *</code> UTC).</li>
      <li><strong>Anonymous daily county totals:</strong> de-identified aggregate counts only, with no individual answers, no <code>zip3</code> and no <code>ip_hash</code> (and suppressed publicly below 5 weekly reports), retained to compare recent weeks against a trailing baseline.</li>
      <li><strong>Daily hashing salt &amp; rate-limit counters:</strong> daily salts are designed to be deleted once their UTC day ends by the daily maintenance Worker (with a 48-hour Workers KV expiration backstop), and rate-limit/burst counters expire within 1–25 hours.</li>
      <li><strong>Cloudflare platform logs &amp; Turnstile diagnostics:</strong> governed by Cloudflare account/service settings (exact retention duration not configured in this repository — <strong>unknown</strong>).</li>
    </ul>

    <h2>What stays on your device</h2>
    <p>While reporting is disabled, <code>ff_last_report</code> is never written. If reporting is enabled and you send an accepted report, your browser stores one <code>localStorage</code> entry, <code>ff_last_report</code>, holding only the timestamp you reported so a device submits at most one report per 7 days; it is never transmitted to us and is removed when you clear site data.</p>

    <h2>Your rights and choices</h2>
    <p>If reporting is enabled, explicit consent is required for each report — the box is never pre-ticked — and you can stop sending reports at any time. Because individual rows store no name, email, account, raw IP address or full 5-digit ZIP code (and daily IP-hashing salts rotate after UTC day rollover), we cannot reliably link a stored pseudonymized row back to you to single out “your” reports later. You can still contact us with any request about consumer health data — to ask about our practices, request deletion of any identifiable correspondence, or appeal a decision — at ${mail}, and we will answer within 45 days.</p>

    <h2>Contact</h2>
    <p>${escapeHtml(site.publisher.legalName)}, ${escapeHtml(site.publisher.address.street)}, ${escapeHtml(site.publisher.address.locality)}, ${escapeHtml(site.publisher.address.region)} ${escapeHtml(site.publisher.address.postalCode)} · ${mail}</p>

    <div class="callout callout--warn" role="note">
      <p class="callout__title">${icon('clock')} Not medical advice</p>
      <p>${escapeHtml(disclaimers.notMedical)} If you have trouble breathing, chest pain, confusion or bluish lips, call 911.</p>
    </div>
  `,
    { updated: revisedLabel(path) }
  )}
  `;

  return {
    title: 'Consumer health data privacy notice',
    description:
      'How FluTrack handles optional symptom submissions (currently disabled via FEATURE_REPORT=false): pseudonymized 90-day raw rows vs. anonymous county aggregates, no sale or sharing.',
    path,
    lastmod: revisedOn(path),
    body,
    changefreq: 'yearly',
    priority: 0.3,
    jsonld: [breadcrumbLd(crumbs)],
  };
}

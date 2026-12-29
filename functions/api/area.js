// ===========================================================================
// Cloudflare Pages Function — GET /api/area?zip=<5-digit-ZIP>
//
// "Check your area": official CDC data first, then the community block.
//   { location: { state, county_fips, county_name, source: "zip" },
//     official: { <source>: { week_ending, fetched_at, … } },
//     community: { n, suppressed, pct_ili, n_pos_flu, badge, label },
//     meaning, … }
//
// Location: valid explicit 5-digit U.S. ZIP code only (`^\d{5}$`). Blank,
// whitespace-padded, ZIP+4, malformed, duplicate (`?zip=…&zip=…`) or
// unexpected query parameters are rejected with 422 `bad_zip`, without reading
// `request.cf` or falling back to IP geolocation.
//
// Privacy & caching: every GET /api/area response — 200 JSON, 200 HTML, and
// 4xx JSON/HTML errors — carries `Cache-Control: private, no-store`,
// `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`, and `Vary: Accept`.
// A no-JS GET (Accept: text/html) gets a server-rendered result page with
// `script-src 'none'`.
// ===========================================================================

import { json, html } from '../../src/server/http.js';
import { resolveExplicitZip, EXPLICIT_ZIP5_RE } from '../../src/server/geo.js';
import { makeZipLookup } from '../../src/server/zip-lookup.js';
import { assembleArea } from '../../src/server/area.js';
import { resultPage, messagePage, stylesheetHref, PAGE_HEADERS } from '../../src/server/page.js';

export const LOOKUP_CACHE = 'private, no-store';

const LOOKUP_HEADERS = {
  'Cache-Control': LOOKUP_CACHE,
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex',
  Vary: 'Accept',
};

const HTML_LOOKUP_HEADERS = {
  ...PAGE_HEADERS,
  ...LOOKUP_HEADERS,
};

/**
 * Extract the single explicit 5-digit ZIP from the query string, or null if
 * missing, blank, padded, ZIP+4, duplicated, or accompanied by unknown params.
 */
function parseStrictZipQuery(url) {
  const rawQuery = url.search.startsWith('?') ? url.search.slice(1) : '';
  if (!rawQuery) return null;
  let zip = null;
  let seenFormat = false;
  for (const part of rawQuery.split('&')) {
    if (!part) return null;
    const eq = part.indexOf('=');
    if (eq === -1) return null;
    const rawKey = part.slice(0, eq);
    const rawVal = part.slice(eq + 1);
    if (rawKey === 'zip') {
      if (zip !== null || !EXPLICIT_ZIP5_RE.test(rawVal)) return null;
      zip = rawVal;
    } else if (rawKey === 'format') {
      if (seenFormat || rawVal !== 'json') return null;
      seenFormat = true;
    } else {
      return null;
    }
  }
  return zip;
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const formatValues = url.searchParams.getAll('format');
  const forceJson = formatValues.length === 1 && formatValues[0] === 'json';
  const asHtml = (request.headers.get('accept') || '').includes('text/html') && !forceJson;

  const strictZip = parseStrictZipQuery(url);
  const resolved = await resolveExplicitZip(strictZip, makeZipLookup(env, request));
  if (!resolved.ok) {
    if (asHtml) {
      const css = await stylesheetHref(env, request);
      return html(
        messagePage({ title: 'Check your area', message: resolved.message, css }),
        resolved.status,
        HTML_LOOKUP_HEADERS
      );
    }
    return json({ error: resolved.error, message: resolved.message }, resolved.status, LOOKUP_HEADERS);
  }

  const payload = await assembleArea(context, resolved.location);
  if (asHtml) {
    const css = await stylesheetHref(env, request);
    return html(resultPage({ payload, css }), 200, HTML_LOOKUP_HEADERS);
  }
  return json(payload, 200, LOOKUP_HEADERS);
}

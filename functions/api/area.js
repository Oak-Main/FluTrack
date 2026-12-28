// ===========================================================================
// Cloudflare Pages Function — GET /api/area?zip=
//
// "Check your area": official CDC data first, then the community block.
//   { location: { state, county_fips, county_name, source },
//     official: { <source>: { week_ending, fetched_at, … } },
//     community: { n, suppressed, pct_ili, n_pos_flu, badge, label },
//     meaning, … }
// Location: the ZIP if given, else Cloudflare's request.cf. A visitor outside
// the US without a ZIP gets 403 { error: "us_only" }.
//
// Caching: 15 minutes. A JSON response for an explicit 5-digit ZIP is public;
// any response derived from the visitor's IP (or carrying extra characters in
// `zip`, or rendered as HTML) is `private`, so no shared cache can hand one
// person's approximate location or lookup URL to another.
// A no-JS GET (Accept: text/html) gets a server-rendered result page with
// Referrer-Policy: no-referrer and X-Robots-Tag: noindex.
// ===========================================================================

import { json, html, AREA_CACHE } from '../../src/server/http.js';
import { resolveLocation } from '../../src/server/geo.js';
import { makeZipLookup } from '../../src/server/zip-lookup.js';
import { assembleArea } from '../../src/server/area.js';
import { resultPage, messagePage, stylesheetHref, PAGE_HEADERS } from '../../src/server/page.js';

const PRIVATE_AREA_CACHE = AREA_CACHE.replace('public', 'private');

const LOOKUP_HEADERS = {
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex',
  Vary: 'Accept',
};

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const rawZip = url.searchParams.get('zip');
  const asHtml = (request.headers.get('accept') || '').includes('text/html') && url.searchParams.get('format') !== 'json';

  const resolved = await resolveLocation({ zip: rawZip, cf: request.cf || {}, lookupZip: makeZipLookup(env, request), allowZipFromAbroad: true });
  if (!resolved.ok) {
    if (asHtml) {
      const css = await stylesheetHref(env, request);
      return html(
        messagePage({ title: resolved.error === 'us_only' ? 'US-only for now' : 'Check your area', message: resolved.message, css }),
        resolved.status,
        { ...PAGE_HEADERS, Vary: 'Accept' }
      );
    }
    return json({ error: resolved.error, message: resolved.message }, resolved.status, LOOKUP_HEADERS);
  }

  const isPublicZip = rawZip !== null && /^\d{5}$/.test(rawZip) && resolved.location.source === 'zip';
  const cacheControl = isPublicZip ? AREA_CACHE : PRIVATE_AREA_CACHE;

  const payload = await assembleArea(context, resolved.location);
  if (asHtml) {
    const css = await stylesheetHref(env, request);
    return html(resultPage({ payload, css }), 200, { ...PAGE_HEADERS, 'Cache-Control': PRIVATE_AREA_CACHE, Vary: 'Accept' });
  }
  return json(payload, 200, { ...LOOKUP_HEADERS, 'Cache-Control': cacheControl });
}

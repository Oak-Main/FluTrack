// ===========================================================================
// Google Analytics 4, behind the consent gate.
//
// GA4 sets first-party cookies (_ga, _ga_*), so it is an `analytics` vendor
// and goes through consent.js like any other non-essential tag: nothing here
// runs, and gtag.js is not even requested, until analytics storage has been
// granted. Registering it is what arms the consent banner.
//
// Privacy hardening:
//   * Error and lookup routes (/api/*, /404.html, /offline.html, and any page
//     carrying <meta name="robots" content="…noindex…">) never register or
//     fire GA4, even when analytics consent was previously granted.
//   * On ordinary public pages, consented GA4 beacons pass a query-free
//     `page_location` (origin + pathname only, stripping `?zip=` or any other
//     query/hash) and a sanitized `page_referrer` (suppressing `/api/*` and
//     error-route referrers, and stripping query strings).
// ===========================================================================

import { register, onChange, currentGrants } from './consent.js';

export const GA4_LOADER = 'https://www.googletagmanager.com/gtag/js';
const ID_PATTERN = /^G-[A-Z0-9]{4,16}$/;

/**
 * True on lookup or non-indexable error/offline routes where analytics beacons
 * and consent prompts must never fire (including unknown URLs served via
 * /404.html, which carries `<meta name="robots" content="noindex,follow">`).
 */
export function isSuppressedAnalyticsRoute(doc = globalThis.document, win = globalThis) {
  const pathname = String(win?.location?.pathname || '');
  if (pathname.startsWith('/api/') || pathname === '/404.html' || pathname === '/offline.html') {
    return true;
  }
  const robots = doc?.querySelector?.('meta[name="robots"]')?.getAttribute?.('content') || '';
  return /\bnoindex\b/i.test(robots);
}

/**
 * Strip query strings and fragments from `page_location`, and strip query
 * strings or `/api/*` / error-route paths from `page_referrer`.
 */
export function sanitizeAnalyticsParams(doc = globalThis.document, win = globalThis) {
  const origin = win?.location?.origin;
  const pathname = win?.location?.pathname;
  if (!origin || !pathname) return null;
  let pageReferrer = '';
  const rawRef = String(doc?.referrer || '');
  if (rawRef) {
    try {
      const refUrl = new URL(rawRef);
      if (refUrl.origin === origin) {
        if (!refUrl.pathname.startsWith('/api/') && refUrl.pathname !== '/404.html' && refUrl.pathname !== '/offline.html') {
          pageReferrer = `${refUrl.origin}${refUrl.pathname}`;
        }
      } else if (refUrl.protocol === 'https:' || refUrl.protocol === 'http:') {
        pageReferrer = `${refUrl.origin}/`;
      }
    } catch (e) {
      pageReferrer = '';
    }
  }
  return {
    page_location: `${origin}${pathname}`,
    page_referrer: pageReferrer,
  };
}

/**
 * Disable GA4 hits in the current window and expire any first-party _ga / _ga_*
 * cookies when analytics storage is denied or withdrawn.
 */
export function disableGa4(measurementId, doc = globalThis.document, win = globalThis) {
  if (win && measurementId) win[`ga-disable-${measurementId}`] = true;
  if (!doc || typeof doc.cookie !== 'string') return;
  const names = doc.cookie
    .split(';')
    .map((part) => part.split('=')[0].trim())
    .filter((name) => name === '_ga' || name.startsWith('_ga_'));
  if (!names.length) return;
  const host = win?.location?.hostname || '';
  const parts = host.split('.').filter(Boolean);
  const domains = ['', host ? `; domain=${host}` : '', parts.length >= 2 ? `; domain=.${parts.slice(-2).join('.')}` : ''];
  for (const name of names) {
    for (const domain of new Set(domains)) {
      doc.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; path=/${domain}; SameSite=Lax`;
    }
  }
}

/**
 * The consent-gate vendor for one GA4 property. `load()` is called at most once
 * by consent.js, and only after the analytics category is granted.
 */
export function ga4Vendor(measurementId, doc = globalThis.document, win = globalThis) {
  return {
    key: 'google-analytics-4',
    category: 'analytics',
    label: 'Google Analytics 4',
    load() {
      if (isSuppressedAnalyticsRoute(doc, win)) {
        if (win && measurementId) win[`ga-disable-${measurementId}`] = true;
        return;
      }
      if (win && win[`ga-disable-${measurementId}`]) delete win[`ga-disable-${measurementId}`];
      win.dataLayer = win.dataLayer || [];
      // gtag() must push the Arguments object itself, not an array copy.
      function gtag() {
        win.dataLayer.push(arguments);
      }
      win.gtag = win.gtag || gtag;
      gtag('js', new Date());
      const cleanParams = sanitizeAnalyticsParams(doc, win);
      if (cleanParams) gtag('config', measurementId, cleanParams);
      else gtag('config', measurementId);

      // Exactly one loader, even if something else already added one.
      if (doc.querySelector(`script[src^="${GA4_LOADER}"]`)) return;
      const s = doc.createElement('script');
      s.async = true;
      s.src = `${GA4_LOADER}?id=${encodeURIComponent(measurementId)}`;
      doc.head.appendChild(s);
    },
  };
}

if (typeof document !== 'undefined') {
  const id = document.querySelector('script[data-ga4-id]')?.getAttribute('data-ga4-id') || '';
  if (ID_PATTERN.test(id)) {
    if (isSuppressedAnalyticsRoute(document, globalThis)) {
      globalThis[`ga-disable-${id}`] = true;
    } else {
      if (!currentGrants().analytics) disableGa4(id, document, globalThis);
      onChange((record) => {
        if (!record?.grants?.analytics) disableGa4(id, document, globalThis);
      });
      register(ga4Vendor(id));
    }
  }
}

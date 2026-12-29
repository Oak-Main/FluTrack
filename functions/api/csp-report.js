// ===========================================================================
// Cloudflare Pages Function — POST /api/csp-report
//
// First-party collector for Content-Security-Policy violation reports. The
// `_headers` CSP names it twice, because the two report transports are not
// interchangeable:
//   * `report-uri /api/csp-report`  — deprecated, but still the only form
//                                     Safari sends. Content-Type is
//                                     application/csp-report.
//   * `report-to csp-endpoint`      — the current Reporting API, declared by
//                                     the Reporting-Endpoints response header.
//                                     Content-Type is application/reports+json.
//
// A `report-to` directive pointing at nothing is worse than no reporting at
// all: the policy claims an oversight mechanism that silently discards every
// violation. This endpoint is deliberately small — it validates, bounds, and
// logs a compact summary to the Workers log stream. It stores nothing, sets no
// cookie, and returns no body, so there is no personal-data response here to
// mis-scope with CORS. No Access-Control-Allow-Origin header is emitted at all,
// and credentials are never accepted cross-origin: reports are same-origin by
// construction.
// ===========================================================================

// Reports are unauthenticated and attacker-reachable, so the body is bounded
// before it is ever parsed.
const MAX_BODY_BYTES = 64 * 1024;

const ACCEPTED_TYPES = /^application\/(csp-report|reports\+json|json)\b/;

// Browser extensions inject scripts and styles into every page and generate a
// constant stream of violations that say nothing about this site's policy.
const NOISE_SCHEMES =
  /^(chrome|moz|safari-web|safari|webkit|ms-browser)-extension:|^about:|^data:text\/html/i;

const ALLOWED_DIRECTIVES = new Set([
  'base-uri',
  'child-src',
  'connect-src',
  'default-src',
  'font-src',
  'form-action',
  'frame-ancestors',
  'frame-src',
  'img-src',
  'manifest-src',
  'media-src',
  'navigate-to',
  'object-src',
  'prefetch-src',
  'require-trusted-types-for',
  'sandbox',
  'script-src',
  'script-src-attr',
  'script-src-elem',
  'style-src',
  'style-src-attr',
  'style-src-elem',
  'trusted-types',
  'upgrade-insecure-requests',
  'worker-src',
]);

const SAFE_BLOCKED_KEYWORDS = new Set([
  'inline',
  'eval',
  'wasm-eval',
  'trusted-types-sink',
  'self',
  'blob',
  'data',
  'filesystem',
]);

const MAX_PATH_LENGTH = 128;

const NO_STORE = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

export async function onRequestPost({ request }) {
  const type = (request.headers.get('content-type') || '').toLowerCase();
  if (!ACCEPTED_TYPES.test(type)) {
    return new Response(null, { status: 415, headers: NO_STORE });
  }

  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_BODY_BYTES) {
    return new Response(null, { status: 413, headers: NO_STORE });
  }

  let raw;
  try {
    raw = await request.text();
  } catch (e) {
    return new Response(null, { status: 400, headers: NO_STORE });
  }
  // Content-Length is a claim, not a guarantee — check the body we actually got.
  if (raw.length > MAX_BODY_BYTES) {
    return new Response(null, { status: 413, headers: NO_STORE });
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return new Response(null, { status: 400, headers: NO_STORE });
  }

  for (const report of normalize(parsed)) {
    // One compact line per real violation: allowlisted directive plus safe
    // origin/path only. Query strings, URL fragments, credentials, raw script
    // samples, IP addresses, user-agents, and cookies are never logged.
    console.warn(`[csp] ${report.effectiveDirective} blocked ${report.blockedUri} on ${report.documentUri}`);
  }

  // 204: the browser wants an acknowledgement, not a payload.
  return new Response(null, { status: 204, headers: NO_STORE });
}

/**
 * Normalize a reported directive to an allowlisted CSP directive name, or "unknown".
 */
export function sanitizeDirective(value) {
  const token = String(value || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
    .toLowerCase()
    .split(/\s+/)[0];
  return ALLOWED_DIRECTIVES.has(token) ? token : 'unknown';
}

/**
 * Reduce a reported URI to `origin + bounded pathname` for http/https URLs
 * (or an allowlisted scheme/keyword token for `blocked-uri`), stripping all
 * query strings, fragments, userinfo credentials, and trailing forged lines.
 */
export function sanitizeCspUri(value, { allowKeywords = false } = {}) {
  const trimmed = String(value || '').trim();
  if (!trimmed) return 'unknown';
  const firstToken = trimmed.split(/[\s\u0000-\u001F\u007F]/)[0];
  if (!firstToken) return 'unknown';

  const unquoted = firstToken.replace(/^'+|'+$/g, '').toLowerCase();
  if (allowKeywords) {
    if (SAFE_BLOCKED_KEYWORDS.has(unquoted)) return unquoted;
    if (/^data:/i.test(firstToken)) return 'data';
    if (/^blob:/i.test(firstToken)) return 'blob';
    if (/^filesystem:/i.test(firstToken)) return 'filesystem';
  }

  let parsed;
  try {
    parsed = new URL(firstToken);
  } catch (e) {
    return 'unknown';
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return 'unknown';
  if (!parsed.hostname) return 'unknown';
  const safePath = (parsed.pathname || '/').replace(/[\u0000-\u001F\u007F]/g, '').slice(0, MAX_PATH_LENGTH);
  return `${parsed.origin}${safePath}`;
}

/**
 * Flatten either transport into one sanitized shape (excluding raw script samples).
 * `report-uri` posts a single `{"csp-report": {...}}`; the Reporting API posts
 * an array of `{ type, body }` envelopes that may also carry non-CSP reports.
 */
function normalize(payload) {
  const out = [];
  const push = (body) => {
    if (!body || typeof body !== 'object') return;
    const rawBlocked = String(body['blocked-uri'] || body.blockedURL || '').trim();
    if (NOISE_SCHEMES.test(rawBlocked)) return;
    out.push({
      effectiveDirective: sanitizeDirective(
        body['effective-directive'] || body.effectiveDirective || body['violated-directive']
      ),
      blockedUri: sanitizeCspUri(rawBlocked, { allowKeywords: true }),
      documentUri: sanitizeCspUri(body['document-uri'] || body.documentURL, { allowKeywords: false }),
    });
  };

  if (Array.isArray(payload)) {
    for (const entry of payload) {
      if (entry && entry.type === 'csp-violation') push(entry.body);
    }
  } else if (payload && payload['csp-report']) {
    push(payload['csp-report']);
  }
  return out;
}

// ===========================================================================
// flutrack-ingest — the Worker that owns FluTrack's Cron Triggers.
// (Pages Functions cannot run crons, so this is the one standalone Worker.)
//
//   "17 20 * * *" daily official pull
//   "0 8 * * *"   salt rotation, 90-day purge, anomaly checks, aggregates
//   "*/10 * * * *" verify or retry an outstanding Pages publication
//
// The daily pull runs every enabled source; each source fails independently and a
// failed or thin pull writes nothing (D1 keeps the last good week).
//
// After a pull, KV documents are rebuilt one state per invocation through the
// Worker's own loopback binding (ctx.exports), keeping each invocation under
// KV's 1,000-operations cap.
//
// Manual endpoints (all POST, Authorization: Bearer <INGEST_TOKEN>):
//   /__ingest        run the official pull now (?only=nssp_ed,nwss_wval)
//   /__maintenance   run the daily maintenance now
//   /__seed-zip      (re)seed the ZIP→county crosswalk from Census
//   /__kv            internal: rebuild KV docs for {"states":["CA"]}
// GET /health        last run summary (no secrets, no personal data)
// ===========================================================================

import { sourceDefs, runSource } from './pull.js';
import { readPublication, recordPublication, reconcilePublication } from './publication.js';
import { dailyMaintenance } from './maintenance.js';
import { seedZipCrosswalk } from './zip-seed.js';
import { upsertOfficial, loadOfficialRows, docsFromRows } from '../../../src/server/official-store.js';
import { officialKey, OFFICIAL_TTL_SECONDS } from '../../../src/server/sources.js';
import { states } from '../../../src/scripts/states-data.js';
import { COUNTY_NAMES } from '../../../src/server/county-names.js';

const PULL_CRON = '17 20 * * *';
const PUBLICATION_CRON = '*/10 * * * *';
const MAINTENANCE_CRON = '0 8 * * *';
const LAST_RUN_KEY = 'ingest:last';
const CONFIRMED_KEY = 'ingest:last-confirmed';
const LAST_SCHEDULED_KEY = 'ingest:last-scheduled';

const COUNTIES_BY_STATE = (() => {
  const m = new Map();
  for (const fips of Object.keys(COUNTY_NAMES)) {
    const st = states.find((s) => s.fips === fips.slice(0, 2));
    if (!st) continue;
    if (!m.has(st.abbr)) m.set(st.abbr, []);
    m.get(st.abbr).push(fips);
  }
  return m;
})();

const json = (data, status = 200) =>
  new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

/** Constant-time bearer-token check. */
export async function authorized(request, env) {
  const expected = env.INGEST_TOKEN;
  if (!expected) return false;
  const got = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(got)),
    crypto.subtle.digest('SHA-256', enc.encode(expected)),
  ]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i += 1) diff |= x[i] ^ y[i];
  return diff === 0 && got.length > 0;
}

/**
 * Rebuild the KV documents for some states (and their counties) from D1.
 * Kept per state so one invocation stays far below KV's 1,000-operation cap.
 */
export async function writeKvForStates(env, abbrs, now = new Date()) {
  let written = 0;
  for (const abbr of abbrs) {
    const geoIds = [abbr, ...(COUNTIES_BY_STATE.get(abbr) || [])];
    const rows = await loadOfficialRows(env.DB, geoIds, now);
    const docs = docsFromRows(rows, now);
    for (const [key, doc] of docs) {
      const [level, id] = key.split(':');
      await env.OFFICIAL_CACHE.put(officialKey(level, id), JSON.stringify(doc), { expirationTtl: OFFICIAL_TTL_SECONDS });
      written += 1;
    }
  }
  return written;
}

/**
 * The Worker's own fetch handler as a binding: ctx.exports.default (the
 * automatic loopback binding, compatibility flag enable_ctx_exports), or an
 * explicit SELF service binding if one is configured. Each call through it is
 * a fresh invocation with its own KV-operation budget.
 */
export function loopback(env, ctx) {
  return ctx?.exports?.default || env.SELF || null;
}

async function fanOutKv(env, now, ctx) {
  const abbrs = states.map((s) => s.abbr);
  const self = loopback(env, ctx);
  const writeState = async (abbr) => {
    if (!self) return writeKvForStates(env, [abbr], now);
    const res = await self.fetch('https://flutrack-ingest/__kv', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.INGEST_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ states: [abbr] }),
    });
    return res.ok ? (await res.json()).written : 0;
  };
  let docs = 0;
  const failed = [];
  const queue = [...abbrs];
  const worker = async () => {
    while (queue.length) {
      const abbr = queue.shift();
      try {
        const written = await writeState(abbr);
        if (Number.isInteger(written) && written > 0) docs += written;
        else failed.push(abbr);
      } catch (e) {
        failed.push(abbr);
      }
    }
  };
  await Promise.all(Array.from({ length: self ? 6 : 1 }, worker));
  return { kv_docs: docs, kv_failed: failed };
}

export async function runIngest(env, options = {}) {
  if (!env.DB) return pullAndStore(env, options);
  const owner = crypto.randomUUID();
  // Expire abandoned leases well after a normal pull. A cron briefly waits
  // for an operator's earlier pull; overlapping manual calls can retry.
  const deadline = Date.now() + (options.scheduledTime == null ? 0 : 120_000);
  do {
    const now = Date.now();
    const lock = await env.DB.prepare(
      'INSERT INTO ingest_lease(id, owner, expires_at) VALUES(1, ?, ?) ' +
      'ON CONFLICT(id) DO UPDATE SET owner=excluded.owner, expires_at=excluded.expires_at WHERE ingest_lease.expires_at <= ?'
    ).bind(owner, now + 30 * 60_000, now).run();
    if (lock.meta.changes === 1) {
      try {
        if (options.scheduledTime != null) {
          const existing = await readPublication(env.DB, new Date(options.scheduledTime).toISOString().slice(0, 10));
          if (existing) return existing.receipt;
        }
        return await pullAndStore(env, options);
      } finally {
        await env.DB.prepare('DELETE FROM ingest_lease WHERE id=1 AND owner=?').bind(owner).run();
      }
    }
    if (Date.now() >= deadline) break;
    await new Promise((resume) => setTimeout(resume, 10_000));
  } while (Date.now() <= deadline);
  const stamp = new Date().toISOString();
  const busy = { confirmed: false, busy: true, started_at: stamp, finished_at: stamp,
    trigger: options.scheduledTime == null ? 'manual' : 'scheduled',
    scheduled_for: options.scheduledTime == null ? null : new Date(options.scheduledTime).toISOString(), sources: {}, rows: 0 };
  if (busy.scheduled_for) await saveReceipt(env, busy);
  return busy;
}

async function pullAndStore(env, { only = null, fetchImpl = fetch, now = new Date(), ctx = null, scheduledTime = null } = {}) {
  const defs = sourceDefs(now, env).filter((d) => !only || only.includes(d.key));
  const results = await Promise.all(defs.map((d) => runSource(d, { env, fetchImpl, now })));
  const good = results.filter((r) => r.ok);
  const rows = good.flatMap((r) => r.rows);
  const summary = {
    started_at: now.toISOString(),
    trigger: scheduledTime == null ? 'manual' : 'scheduled',
    scheduled_for: scheduledTime == null ? null : new Date(scheduledTime).toISOString(),
    sources: Object.fromEntries(results.map((r) => [r.key, {
      ok: r.ok, geos: r.geos, detail: r.reason, latest_week: r.latestWeek ?? null,
      latest_geos: r.latestGeos ?? 0, ...r.admissions,
    }])),
    rows: rows.length,
  };
  try {
    if (rows.length && env.DB) summary.statements = await upsertOfficial(env.DB, rows);
    if (env.DB && env.OFFICIAL_CACHE) Object.assign(summary, await fanOutKv(env, now, ctx));
  } catch (error) {
    console.error('Official storage update failed', error.message);
    summary.storage_error = true;
  }
  summary.finished_at = new Date().toISOString();
  summary.confirmed = !only && good.length === defs.length && !!summary.statements && summary.kv_docs > 0 &&
    !summary.kv_failed?.length && !summary.storage_error;
  await saveReceipt(env, summary);
  return summary;
}

async function saveReceipt(env, summary) {
  // Store the confirmed receipt and publication obligation together. The
  // Pages builder may run in a region that still sees yesterday's KV values.
  await recordPublication(env.DB, summary);
  if (env.OFFICIAL_CACHE) {
    const receipt = JSON.stringify(summary);
    await env.OFFICIAL_CACHE.put(LAST_RUN_KEY, receipt);
    if (summary.confirmed) await env.OFFICIAL_CACHE.put(CONFIRMED_KEY, receipt);
    if (summary.scheduled_for) {
      const day = summary.scheduled_for.slice(0, 10);
      await env.OFFICIAL_CACHE.put(`ingest:scheduled:${day}`, receipt, { expirationTtl: 35 * 86400 });
      await env.OFFICIAL_CACHE.put(LAST_SCHEDULED_KEY, receipt);
    }
  }
}

export default {
  async scheduled(event, env, ctx) {
    if (event.cron === PULL_CRON) {
      ctx.waitUntil(runIngest(env, { ctx, scheduledTime: event.scheduledTime }).then(async (s) => {
        console.log('ingest', JSON.stringify({ confirmed: s.confirmed, rows: s.rows, kv_docs: s.kv_docs, kv_failed: s.kv_failed }));
        if (!s.confirmed) throw new Error('Daily CDC ingest incomplete; see /health');
        await reconcilePublication(env);
      }));
    } else if (event.cron === PUBLICATION_CRON) {
      ctx.waitUntil(reconcilePublication(env));
    } else if (event.cron === MAINTENANCE_CRON) {
      ctx.waitUntil(dailyMaintenance(env).then((s) => console.log('maintenance', JSON.stringify(s))));
    }
  },

  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/health') {
      const day = url.searchParams.get('day');
      if (day !== null) {
        const date = new Date(`${day}T00:00:00Z`);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) {
          return json({ error: 'invalid_day' }, 400);
        }
      }
      const keys = [LAST_RUN_KEY, CONFIRMED_KEY, day ? `ingest:scheduled:${day}` : LAST_SCHEDULED_KEY];
      const [[last, confirmed, scheduled], latest, dated] = await Promise.all([
        Promise.all(keys.map((key) => env.OFFICIAL_CACHE?.get(key, 'json'))),
        readPublication(env.DB), day ? readPublication(env.DB, day) : null,
      ]);
      const selected = day ? dated : latest;
      const newest = (cached, saved) => saved && (!cached || saved.finished_at >= cached.finished_at) ? saved : cached ?? null;
      return json({ ok: true, worker: 'flutrack-ingest', last_run: newest(last, latest?.receipt),
        last_confirmed: newest(confirmed, latest?.receipt), scheduled_run: newest(scheduled, selected?.receipt),
        pages_publication: selected?.publication ?? null });
    }
    if (request.method !== 'POST' || !url.pathname.startsWith('/__')) return json({ error: 'not_found' }, 404);
    if (!(await authorized(request, env))) return json({ error: 'unauthorized' }, 401);

    switch (url.pathname) {
      case '/__ingest': {
        const only = url.searchParams.get('only')?.split(',').filter(Boolean) || null;
        const result = await runIngest(env, { only, ctx });
        return json(result, result.busy ? 409 : 200);
      }
      case '/__kv': {
        const body = await request.json().catch(() => ({}));
        const abbrs = (body.states || []).filter((s) => states.some((x) => x.abbr === s));
        return json({ written: await writeKvForStates(env, abbrs) });
      }
      case '/__maintenance':
        return json(await dailyMaintenance(env));
      case '/__seed-zip':
        return json(await seedZipCrosswalk(env));
      default:
        return json({ error: 'not_found' }, 404);
    }
  },
};

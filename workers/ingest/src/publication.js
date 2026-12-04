import { publicationMatches } from '../../../build/lib/publication-match.mjs';
import { publicIngest, hospitalSection } from '../../../build/lib/daily-ingest.mjs';

const MINUTE = 60_000;
const SITE = 'https://flufollower.com';
const HOOK = /^https:\/\/api\.cloudflare\.com\/client\/v4\/pages\/webhooks\/deploy_hooks\/[0-9a-f-]{36}$/i;
const DEPLOYMENT = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function recordPublication(db, receipt) {
  if (!db || !receipt.confirmed || receipt.trigger !== 'scheduled') return;
  await db.prepare('INSERT INTO pages_publication(day, receipt) VALUES (?, ?) ON CONFLICT(day) DO NOTHING')
    .bind(receipt.scheduled_for.slice(0, 10), JSON.stringify(receipt)).run();
}

export async function readPublication(db, day = null) {
  if (!db) return null;
  const query = day ? db.prepare('SELECT * FROM pages_publication WHERE day = ?').bind(day)
    : db.prepare('SELECT * FROM pages_publication ORDER BY day DESC LIMIT 1');
  const row = await query.first();
  if (!row) return null;
  const iso = (value) => value == null ? null : new Date(value).toISOString();
  return {
    receipt: JSON.parse(row.receipt),
    publication: {
      day: row.day, attempts: row.attempts, requested_at: iso(row.requested_at), deployment_id: row.deployment_id,
      verified_at: iso(row.published_at), last_error: row.last_error,
    },
  };
}

async function visibleOnSite(receipt, fetchImpl) {
  const [snapshot, status, html] = await Promise.all(['/data/snapshot.json', '/data/ingest-status.json', '/'].map(async (path) => {
    const response = await fetchImpl(SITE + path, { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(12_000) });
    if (!response.ok) throw new Error('Public site returned HTTP ' + response.status);
    return path === '/' ? response.text() : response.json();
  }));
  const natural = status?.scheduledCheck;
  if (status?.checkedAt === receipt.finished_at) {
    const expected = publicIngest({ worker: 'flutrack-ingest', last_confirmed: receipt, scheduled_run: receipt }, Date.parse(receipt.finished_at));
    if (hospitalSection(status) !== hospitalSection(expected)) return false;
  }
  return natural?.confirmed === true && natural.scheduledFor === receipt.scheduled_for && natural.checkedAt === receipt.finished_at &&
    publicationMatches({ weekEnding: '', ingestCheckedAt: receipt.finished_at }, snapshot, status, html);
}

async function requestBuild(hook, fetchImpl) {
  if (!HOOK.test(hook)) throw new Error('Production Pages hook is missing or invalid');
  let response;
  try {
    // This Worker's compatibility date supports manual redirect handling.
    // A 3xx fails the response.ok check without forwarding the hook request.
    response = await fetchImpl(hook, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15_000) });
  } catch {
    // Fetch errors can contain the URL, which is a credential.
    throw new Error('Pages hook request did not return a response');
  }
  if (!response.ok) throw new Error('Pages hook returned HTTP ' + response.status);
  const reply = await response.json().catch(() => null);
  if (reply?.success !== true || !DEPLOYMENT.test(reply.result?.id)) throw new Error('Pages returned no deployment ID');
  return reply.result.id;
}

// The daily handler sends immediately. A separate timer resumes only unfinished
// work, including a crash after Pages accepted the POST but before D1 saved its ID.
export async function reconcilePublication(env, { now = Date.now(), fetchImpl = fetch } = {}) {
  const db = env.DB;
  const row = await db.prepare(
    'UPDATE pages_publication SET next_check = ? WHERE day = (SELECT MAX(day) FROM pages_publication) ' +
    'AND published_at IS NULL AND next_check <= ? RETURNING *'
  ).bind(now + 2 * MINUTE, now).first();
  if (!row) return;

  if (row.attempts > 0) {
    const receipt = JSON.parse(row.receipt);
    let visible = false;
    try {
      visible = await visibleOnSite(receipt, fetchImpl);
    } catch {
      await db.prepare("UPDATE pages_publication SET last_error = COALESCE(last_error, 'Public verification unavailable') WHERE day = ?")
        .bind(row.day).run();
    }
    if (visible) {
      await db.prepare('UPDATE pages_publication SET published_at = ?, last_error = NULL WHERE day = ?').bind(now, row.day).run();
      return;
    }
    // A build can queue, or the POST response can be lost. Give it time to
    // reach the domain before resubmitting, then back off on repeated failures.
    const grace = Math.min(6 * 60, 45 * 2 ** Math.min(row.attempts - 1, 3)) * MINUTE;
    if (now - row.requested_at < grace) return;
  }
  await db.prepare('UPDATE pages_publication SET attempts = attempts + 1, requested_at = ?, deployment_id = NULL WHERE day = ?')
    .bind(now, row.day).run();
  let id;
  try {
    id = await requestBuild(env.PAGES_DEPLOY_HOOK, fetchImpl);
  } catch (error) {
    await db.prepare('UPDATE pages_publication SET last_error = ? WHERE day = ?').bind(error.message, row.day).run();
    throw error;
  }
  await db.prepare('UPDATE pages_publication SET deployment_id = ?, last_error = NULL WHERE day = ?').bind(id, row.day).run();
  console.log('Pages accepted confirmed CDC ingest', row.day, id);
}

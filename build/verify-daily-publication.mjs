import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { site } from './lib/site.mjs';
import { hospitalSection, dailyStamp } from './lib/daily-ingest.mjs';
import { assertCurrentScheduled } from './rebuild-gate.mjs';

/** All three resources must agree on the completed pull that readers see. */
export function publicationMatches(built, snapshot, published, html) {
  if (snapshot?.kind !== 'live' || snapshot.weekEnding < built.weekEnding ||
      !html.includes(`data-week="${snapshot.weekEnding}"`)) return false;
  if (!published?.checkedAt || !published.sources) return !built.ingestCheckedAt && !snapshot.ingestCheckedAt && !html.includes('id="hospital-title"');
  return (!built.ingestCheckedAt || published.checkedAt >= built.ingestCheckedAt) && snapshot.ingestCheckedAt === published.checkedAt &&
    (published.checkedAt !== built.ingestCheckedAt || !!built.ingestOverdue === !!published.overdue) &&
    !!snapshot.ingestOverdue === !!published.overdue && html.includes(dailyStamp(published)) && html.includes(hospitalSection(published));
}

async function main() {
  const built = JSON.parse(await readFile(new URL('../dist/data/snapshot.json', import.meta.url), 'utf8'));
  const deadline = Date.now() + 20 * 60_000;
  while (Date.now() < deadline) {
    let live;
    try {
      const resources = await Promise.all(['/data/snapshot.json', '/data/ingest-status.json', '/'].map(async (path) => {
        const r = await fetch(new URL(path, site.origin), { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
        if (path === '/data/ingest-status.json' && r.status === 404 && !built.ingestCheckedAt) return null;
        if (!r.ok) throw new Error(`${path} returned HTTP ${r.status}`);
        return path === '/' ? r.text() : r.json();
      }));
      if (publicationMatches(built, ...resources)) live = resources;
    } catch (error) {
      console.warn(`Public verification: ${error.message}`);
    }
    if (live) {
      console.log(`Verified observation week ${live[0].weekEnding} on ${site.origin}; last confirmed pull ${live[1]?.checkedAt ?? 'unavailable'}`);
      if (process.argv.includes('--scheduled')) assertCurrentScheduled(live[1]);
      return;
    }
    await wait(Math.min(15_000, Math.max(0, deadline - Date.now())));
  }
  throw new Error(`Publication for observation week ${built.weekEnding} could not be verified on the live domain within 20 minutes`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}

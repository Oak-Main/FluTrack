import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { site } from './lib/site.mjs';
import { hospitalSection } from './lib/daily-ingest.mjs';

/** All three resources must agree on the completed pull that readers see. */
export function publicationMatches(built, snapshot, published, html) {
  if (!built.ingestCheckedAt || !published?.checkedAt || !published.sources) return false;
  return snapshot?.kind === 'live' && snapshot.weekEnding >= built.weekEnding &&
    published.checkedAt >= built.ingestCheckedAt && snapshot.ingestCheckedAt === published.checkedAt &&
    html.includes(hospitalSection(published));
}

async function main() {
  const built = JSON.parse(await readFile(new URL('../dist/data/snapshot.json', import.meta.url), 'utf8'));
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const resources = await Promise.all(['/data/snapshot.json', '/data/ingest-status.json', '/'].map(async (path) => {
        const r = await fetch(new URL(path, site.origin), { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
        if (!r.ok) throw new Error(`${path} returned HTTP ${r.status}`);
        return path === '/' ? r.text() : r.json();
      }));
      if (publicationMatches(built, ...resources)) {
        console.log(`Verified ${resources[1].checkedAt} and observation week ${resources[0].weekEnding} on ${site.origin}`);
        return;
      }
    } catch (error) {
      console.warn(`Public verification: ${error.message}`);
    }
    if (attempt < 19) await wait(15_000);
  }
  throw new Error(`The public homepage did not show the confirmed CDC pull from ${built.ingestCheckedAt}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}

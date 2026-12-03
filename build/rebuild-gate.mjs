// ===========================================================================
// Daily rebuild gate (.github/workflows/weekly-rebuild.yml).
//
// After the workflow's preflight build has produced dist/ from the live CDC
// feed, decide whether production needs a rebuild: yes when production is
// serving sample data, an older CDC week, or cannot be read; no when it already
// shows this week and the latest confirmed ingest. Writes the decision to
// $GITHUB_OUTPUT when present.   Usage: node build/rebuild-gate.mjs [--force]
// ===========================================================================

import { readFileSync, appendFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';

/**
 * @param {{ built: object, deployed: object|null, force?: boolean }} input
 * @returns {{ deploy: boolean, reason: string }}
 */
export function shouldDeploy({ built, deployed, force = false, dailyConfirmed = true, workerPublishes = false }) {
  if (built?.kind !== 'live') return { deploy: false, reason: `the preflight build is "${built?.kind}" data, not live — refusing to deploy it` };
  if (force) return { deploy: true, reason: 'forced by workflow input' };
  if (workerPublishes && dailyConfirmed) return { deploy: false, reason: 'the ingest Worker publishes this confirmed daily pull' };
  if (workerPublishes && !deployed) return { deploy: false, reason: 'no readable production snapshot for an independent refresh' };
  if (!deployed) return { deploy: true, reason: 'production snapshot could not be read' };
  if (deployed.kind !== 'live') return { deploy: true, reason: `production is serving ${deployed.kind} data` };
  if (String(built.weekEnding) > String(deployed.weekEnding)) {
    return { deploy: true, reason: `CDC week ${built.weekEnding} is newer than production's ${deployed.weekEnding}` };
  }
  if (built.weekEnding === deployed.weekEnding && built.ingestCheckedAt === deployed.ingestCheckedAt &&
      built.ingestOverdue && !deployed.ingestOverdue) {
    return { deploy: true, reason: 'the last confirmed pull is overdue; publish its dated status' };
  }
  if (dailyConfirmed && built.weekEnding === deployed.weekEnding && built.ingestCheckedAt &&
      (!deployed.ingestCheckedAt || built.ingestCheckedAt > deployed.ingestCheckedAt)) {
    return { deploy: true, reason: `new daily CDC check at ${built.ingestCheckedAt} for the same observation week` };
  }
  return { deploy: false, reason: `production already shows CDC week ${deployed.weekEnding}` };
}

/** Match the most recent daily Worker slot, including a Pages run delayed past midnight UTC. */
export function assertCurrentScheduled(receipt, now = new Date()) {
  const slot = new Date(now);
  slot.setUTCHours(20, 17, 0, 0);
  if (slot > now) slot.setUTCDate(slot.getUTCDate() - 1);
  const natural = receipt?.scheduledCheck;
  const scheduled = Date.parse(natural?.scheduledFor);
  const finished = Date.parse(natural?.checkedAt);
  if (!natural?.confirmed || !(scheduled >= slot.getTime() && scheduled <= now.getTime()) ||
      !(finished >= scheduled && Date.parse(receipt.checkedAt) >= finished)) {
    throw new Error(`Missing confirmed daily CDC run for ${slot.toISOString()}`);
  }
}

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const { site } = await import('./lib/site.mjs');
  const built = JSON.parse(readFileSync(resolve(root, 'dist/data/snapshot.json'), 'utf8'));
  let dailyConfirmed = true;
  if (process.argv.includes('--scheduled')) {
    const file = resolve(root, 'dist/data/ingest-status.json');
    try {
      assertCurrentScheduled(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);
    } catch (error) {
      console.warn(error.message);
      dailyConfirmed = false;
    }
  }
  let deployed = null;
  try {
    const res = await fetch(`${site.origin}/data/snapshot.json`, { headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' } });
    if (res.ok) deployed = await res.json();
  } catch {
    /* unreadable → deploy */
  }
  const { deploy, reason } = shouldDeploy({ built, deployed, force: process.argv.includes('--force'),
    dailyConfirmed, workerPublishes: process.argv.includes('--scheduled') });
  console.log(`${deploy ? 'DEPLOY' : 'SKIP'}: ${reason}`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `deploy=${deploy}\nweek=${built.weekEnding}\nreason=${reason}\n`);
  }
}

// pathToFileURL, not a string splice: `file://${argv[1]}` never matches on
// Windows (backslashes, drive letters), where the gate would then exit 0
// without comparing anything. The truthiness guard first: argv[1] is absent
// for eval/REPL-style imports, and pathToFileURL(undefined) throws.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

import { hospitalSection, dailyStamp } from './daily-ingest.mjs';

/** The two published JSON documents and the visible homepage must agree. */
export function publicationMatches(built, snapshot, published, html) {
  if (snapshot?.kind !== 'live' || snapshot.weekEnding < built.weekEnding ||
      !html.includes(`data-week="${snapshot.weekEnding}"`)) return false;
  if (!published?.checkedAt || !published.sources) return !built.ingestCheckedAt && !snapshot.ingestCheckedAt && !html.includes('id="hospital-title"');
  return (!built.ingestCheckedAt || published.checkedAt >= built.ingestCheckedAt) && snapshot.ingestCheckedAt === published.checkedAt &&
    (published.checkedAt !== built.ingestCheckedAt || !!built.ingestOverdue === !!published.overdue) &&
    !!snapshot.ingestOverdue === !!published.overdue && html.includes(dailyStamp(published)) && html.includes(hospitalSection(published));
}

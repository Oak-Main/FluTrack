import { hospitalSection, dailyStamp } from './daily-ingest.mjs';

// Pages and the Worker can run different builds. Compare the generated blocks
// without presentation-only attributes. Keep the structure, IDs, visible text,
// timestamps, links, and visibility attributes in the comparison.
function evidence(html) {
  return html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<[a-z][^<>]*>/gi, tag => tag.replace(/\s+([\w:-]+)\s*=\s*("[^"]*"|'[^']*')/g, (attr, name, value) => {
      if (name === 'data-aeo-interactive' || name === 'tabindex') return '';
      if (name === 'class' && !/\b(?:hidden|sr-only|invisible)\b/.test(value)) return '';
      return attr;
    }).replace(/\s+>$/, '>'))
    .replace(/>\s+</g, '><');
}

/** The two published JSON documents and the visible homepage must agree. */
export function publicationMatches(built, snapshot, published, html) {
  if (typeof html !== 'string') return false;
  const page = evidence(html);
  if (snapshot?.kind !== 'live' || snapshot.weekEnding < built.weekEnding ||
      !page.includes(`data-week="${snapshot.weekEnding}"`)) return false;
  if (!published?.checkedAt || !published.sources) return !built.ingestCheckedAt && !snapshot.ingestCheckedAt && !page.includes('id="hospital-title"');
  return (!built.ingestCheckedAt || published.checkedAt >= built.ingestCheckedAt) && snapshot.ingestCheckedAt === published.checkedAt &&
    (published.checkedAt !== built.ingestCheckedAt || !!built.ingestOverdue === !!published.overdue) &&
    !!snapshot.ingestOverdue === !!published.overdue &&
    page.includes(evidence(dailyStamp(published))) && page.includes(evidence(hospitalSection(published)));
}

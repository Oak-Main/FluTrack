import { hospitalSection, dailyStamp } from './daily-ingest.mjs';

// Pages and the Worker can run different builds. Compare the generated blocks
// without presentation-only attributes. Keep the structure, IDs, visible text,
// timestamps, links, and visibility attributes in the comparison.
function evidence(fragment) {
  return fragment.replace(/<[a-z][^<>]*>/gi, tag => tag.replace(/\s+([\w:-]+)\s*=\s*("[^"]*"|'[^']*')/g, (attr, name, value) => {
    if (name === 'data-aeo-interactive' || name === 'tabindex') return '';
    if (name === 'class' && !/\b(?:hidden|sr-only|invisible)\b/.test(value)) return '';
    return attr;
  }).replace(/\s+>$/, '>'))
    .replace(/>\s+</g, '><');
}

// Compare each contiguous fragment separately. Never stitch markup across a
// comment, template or script boundary, even if an element is unterminated.
const nonVisible = /<!--[\s\S]*?(?:-->|$)|<script\b[\s\S]*?(?:<\/script\s*>|$)|<style\b[\s\S]*?(?:<\/style\s*>|$)|<template\b[\s\S]*?(?:<\/template\s*>|$)/i;

/** The two published JSON documents and the visible homepage must agree. */
export function publicationMatches(built, snapshot, published, html) {
  if (typeof html !== 'string') return false;
  const fragments = html.split(nonVisible).map(evidence);
  const contains = expected => fragments.some(fragment => fragment.includes(expected));
  if (snapshot?.kind !== 'live' || snapshot.weekEnding < built.weekEnding ||
      !contains(`data-week="${snapshot.weekEnding}"`)) return false;
  if (!published?.checkedAt || !published.sources) return !built.ingestCheckedAt && !snapshot.ingestCheckedAt && !contains('id="hospital-title"');
  return (!built.ingestCheckedAt || published.checkedAt >= built.ingestCheckedAt) && snapshot.ingestCheckedAt === published.checkedAt &&
    (published.checkedAt !== built.ingestCheckedAt || !!built.ingestOverdue === !!published.overdue) &&
    !!snapshot.ingestOverdue === !!published.overdue &&
    contains(evidence(dailyStamp(published))) && contains(evidence(hospitalSection(published)));
}

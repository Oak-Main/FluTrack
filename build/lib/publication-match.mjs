import { hospitalSection, dailyStamp } from './daily-ingest.mjs';

// Compare lexical HTML tokens, not strings with markup removed. The publisher
// emits explicit, balanced tags and quoted attributes; reject ambiguous markup
// rather than accepting evidence from comments, inert elements or attributes.
const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
const RAW = new Set('script style textarea title noscript xmp iframe noembed noframes'.split(' '));
const FOREIGN = new Set(['svg', 'math']);
const PRESENTATION = new Set(['data-aeo-interactive', 'tabindex']);

function scan(html) {
  const fragments = [[]];
  const skip = [];
  const tags = [];
  const boundary = () => { if (fragments.at(-1).length) fragments.push([]); };
  const add = token => { if (!skip.length) fragments.at(-1).push(token); };
  const tagPattern = /<(\/?)([a-z][\w:-]*)(?=[\t\n\f\r />])((?:[^"'<>]|"[^"]*"|'[^']*')*)>/iy;
  const attrPattern = /\s+([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+)))?/y;
  let i = 0;
  while (i < html.length) {
    if (html[i] !== '<') {
      const next = html.indexOf('<', i);
      const end = next < 0 ? html.length : next;
      const body = html.slice(i, end);
      if (body.trim()) add(JSON.stringify(['text', body]));
      i = end;
      continue;
    }
    if (html.startsWith('<!--', i)) {
      boundary();
      const end = html.indexOf('-->', i + 4);
      if (end < 0) break;
      i = end + 3;
      continue;
    }
    if (/^<!doctype\s+html\s*>/i.test(html.slice(i, i + 32))) {
      boundary();
      i = html.indexOf('>', i) + 1;
      continue;
    }
    tagPattern.lastIndex = i;
    const match = tagPattern.exec(html);
    if (!match) return null;
    i = tagPattern.lastIndex;
    const [, closing, rawName, tail] = match;
    const name = rawName.toLowerCase();
    const selfClosing = /\/\s*$/.test(tail);
    const attrs = new Map();
    let at = 0;
    while (at < tail.length) {
      if (/^\s*\/?\s*$/.test(tail.slice(at))) break;
      attrPattern.lastIndex = at;
      const attr = attrPattern.exec(tail);
      if (!attr) return null;
      const key = attr[1].toLowerCase();
      if (attrs.has(key)) return null;
      attrs.set(key, attr[2] ?? attr[3] ?? attr[4] ?? null);
      at = attrPattern.lastIndex;
    }
    if (closing) {
      if (attrs.size || selfClosing) return null;
      if (skip.length) {
        if (skip.at(-1) === name) skip.pop();
        if (!skip.length) boundary();
      } else add(JSON.stringify(['end', name]));
      continue;
    }
    if (RAW.has(name)) {
      boundary();
      const close = new RegExp('</' + name + '\\s*>', 'ig');
      close.lastIndex = i;
      const end = close.exec(html);
      if (!end) break;
      i = close.lastIndex;
      continue;
    }
    const foreign = FOREIGN.has(name) || skip.some(tag => FOREIGN.has(tag));
    const hidden = name === 'template' || foreign || attrs.has('hidden') || attrs.has('inert') ||
      /^true$/i.test(attrs.get('aria-hidden') || '') ||
      /(?:^|\s)(?:hidden|invisible)(?:\s|$)/.test(attrs.get('class') || '') ||
      /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(attrs.get('style') || '');
    if (skip.length || hidden) {
      boundary();
      // SVG/MathML cannot provide this HTML publication evidence and are
      // skipped as complete regions. Their self-closing descendants really
      // close, unlike non-void HTML elements with a stray slash.
      if (!VOID.has(name) && !(foreign && selfClosing)) skip.push(name);
      continue;
    }
    tags.push(attrs);
    const retained = [...attrs].filter(([key, value]) => !PRESENTATION.has(key) &&
      (key !== 'class' || /\b(?:hidden|sr-only|invisible)\b/.test(value || '')));
    add(JSON.stringify(['start', name, retained]));
  }
  return { fragments, tags };
}

function containsBlock(page, html) {
  const expected = scan(html);
  if (!expected || expected.fragments.length !== 1) return false;
  const tokens = expected.fragments[0];
  return tokens.length > 0 && page.fragments.some(fragment => fragment.some((token, i) =>
    token === tokens[0] && tokens.every((value, j) => fragment[i + j] === value)));
}

/** The two published JSON documents and reader-visible homepage must agree. */
export function publicationMatches(built, snapshot, published, html) {
  if (typeof html !== 'string') return false;
  const page = scan(html);
  if (!page || snapshot?.kind !== 'live' || snapshot.weekEnding < built.weekEnding ||
      !page.tags.some(attrs => attrs.get('data-week') === snapshot.weekEnding)) return false;
  if (!published?.checkedAt || !published.sources) return !built.ingestCheckedAt && !snapshot.ingestCheckedAt &&
    !page.tags.some(attrs => attrs.get('id') === 'hospital-title');
  return (!built.ingestCheckedAt || published.checkedAt >= built.ingestCheckedAt) && snapshot.ingestCheckedAt === published.checkedAt &&
    (published.checkedAt !== built.ingestCheckedAt || !!built.ingestOverdue === !!published.overdue) &&
    !!snapshot.ingestOverdue === !!published.overdue &&
    containsBlock(page, dailyStamp(published)) && containsBlock(page, hospitalSection(published));
}

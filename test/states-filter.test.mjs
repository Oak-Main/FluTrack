import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { states } from '../src/scripts/states-data.js';

const source = readFileSync(new URL('../src/scripts/states-filter.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles/components.css', import.meta.url), 'utf8');

function fixture(search = '') {
  const chips = states.map(({ name }) => ({
    name, hidden: false, querySelector: () => ({ textContent: name }),
  }));
  const listeners = {};
  const input = { value: '', addEventListener: (type, handler) => { listeners[type] = handler; } };
  const empty = { hidden: true };
  const count = { textContent: '' };
  const elements = {
    'state-filter-form': { addEventListener: () => {} },
    'state-filter': input,
    'state-grid': { querySelectorAll: () => chips },
    'state-filter-count': count,
    'state-empty': empty,
  };
  runInNewContext(source, {
    document: { getElementById: (id) => elements[id] },
    window: { location: { search } },
    URLSearchParams,
  });
  return {
    apply(query) { input.value = query; listeners.input(); },
    visible: () => chips.filter((chip) => !chip.hidden).map((chip) => chip.name),
    empty, count,
  };
}

test('directory filter updates cards, count and empty state; clearing restores all 51', () => {
  const f = fixture();
  assert.equal(f.visible().length, 51);
  assert.equal(f.empty.hidden, true);
  f.apply('  nEw JeRsEy  ');
  assert.deepEqual(f.visible(), ['New Jersey']);
  assert.equal(f.count.textContent, '1 of 51');
  assert.equal(f.empty.hidden, true);
  f.apply('new');
  assert.deepEqual(f.visible(), states.filter(({ name }) => name.toLowerCase().includes('new')).map(({ name }) => name));
  assert.equal(f.empty.hidden, true);
  f.apply('not a state');
  assert.deepEqual(f.visible(), []);
  assert.equal(f.count.textContent, '0 of 51');
  assert.equal(f.empty.hidden, false);
  f.apply('');
  assert.equal(f.visible().length, 51);
  assert.equal(f.count.textContent, '');
  assert.equal(f.empty.hidden, true);
});

test('directory search query is applied on load', () => {
  const f = fixture('?q=New%20Jersey');
  assert.deepEqual(f.visible(), ['New Jersey']);
  assert.equal(f.count.textContent, '1 of 51');
  assert.equal(f.empty.hidden, true);
});

test('directory hidden state overrides the cards and notice authored flex display', () => {
  // The UA [hidden] rule alone loses to author-level display:flex. Require
  // the scoped display:none override for both independently hidden elements.
  assert.match(css, /\.state-chip\[hidden\]\s*,\s*#state-empty\[hidden\]\s*\{\s*display:\s*none\s*;\s*\}/);
});

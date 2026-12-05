import assert from 'node:assert/strict';
import { test } from 'node:test';
import { livingSelection, pruneSelection, selectEvery, selectRange, toggleSelection } from '../src/shared/selection.js';

const ids = ['a', 'b', 'c', 'd', 'e'];

test('selection toggles one track at a time without touching the source set', () => {
  const start = new Set<string>();
  const one = toggleSelection(start, 'b');
  assert.deepEqual([...one], ['b']);
  assert.equal(start.size, 0, 'the previous set is never mutated');
  assert.deepEqual([...toggleSelection(one, 'b')], []);
  assert.deepEqual([...toggleSelection(one, 'd')], ['b', 'd']);
});

test('shift-click selects the span in both directions and keeps earlier choices', () => {
  assert.deepEqual([...selectRange(new Set(['a']), ids, 'b', 'd')], ['a', 'b', 'c', 'd']);
  assert.deepEqual([...selectRange(new Set<string>(), ids, 'd', 'b')], ['b', 'c', 'd']);
  assert.deepEqual([...selectRange(new Set<string>(), ids, 'c', 'c')], ['c']);
  // A vanished anchor falls back to a single toggle instead of a wrong span.
  assert.deepEqual([...selectRange(new Set<string>(), ids, 'zz', 'c')], ['c']);
  assert.deepEqual([...selectRange(new Set<string>(), ids, undefined, 'c')], ['c']);
});

test('selection drops tracks that are no longer in the library', () => {
  const chosen = selectEvery(ids);
  assert.deepEqual(livingSelection(chosen, ['a', 'c']), ['a', 'c']);
  assert.equal(pruneSelection(chosen, ids), chosen, 'an untouched selection keeps its identity');
  assert.deepEqual([...pruneSelection(chosen, ['a', 'c'])], ['a', 'c']);
});

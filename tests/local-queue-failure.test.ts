import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claimLocalFailure, nextAfterLocalFailure } from '../src/shared/local-queue-failure.js';
import { startQueue } from '../src/shared/queue.js';
import type { Repeat } from '../src/shared/queue.js';

function local(id: string, failedIds?: Set<string>) {
  return { track: { id }, requested: true, failedIds };
}

test('a terminal decode failure advances from the broken item to the next without changing queue order', () => {
  const queue = startQueue(['valid-wav', 'misnamed-wav', 'untagged-wav'], 'misnamed-wav');
  const deck = local('misnamed-wav');
  const failed = claimLocalFailure(deck, deck, 3)!;
  assert.deepEqual([...failed], ['misnamed-wav']);
  assert.equal(nextAfterLocalFailure(queue, deck.track.id, failed), 'untagged-wav');
  assert.deepEqual(queue.order, ['valid-wav', 'misnamed-wav', 'untagged-wav']);
  assert.equal(queue.currentId, 'misnamed-wav');
});

test('decode error and rejected play promise consume at most one transition in either order', () => {
  for (const promiseFirst of [true, false]) {
    const deck = local('b');
    const onError = () => claimLocalFailure(deck, deck, 4);
    const onReject = () => claimLocalFailure(deck, deck, undefined, 'NotSupportedError');
    const [first, second] = promiseFirst ? [onReject, onError] : [onError, onReject];
    assert.deepEqual(first(), new Set(['b']));
    assert.equal(second(), undefined);
  }
});

test('repeat-all wraps, but even partly playable broken files cannot cycle forever', () => {
  const queue = startQueue(['a', 'b', 'c'], 'c', 'all');
  const attempts = [];
  let chain: Set<string> | undefined;
  let id: string | null = 'c';
  while (id && attempts.length < 6) {
    attempts.push(id);
    const deck = local(id, chain);
    chain = claimLocalFailure(deck, deck, 3)!;
    id = nextAfterLocalFailure({ ...queue, currentId: id }, id, chain);
  }
  assert.deepEqual(attempts, ['c', 'a', 'b']);
  assert.equal(id, null);
  const retry = local('a');
  assert.deepEqual(claimLocalFailure(retry, retry, 3), new Set(['a']));
});

test('repeat-one, single-track repeat-all, end with repeat off and stale current cannot schedule a retry', () => {
  const failed = new Set(['c']);
  for (const mode of ['one', 'off'] as const) {
    assert.equal(nextAfterLocalFailure(startQueue(['a', 'b', 'c'], 'c', mode), 'c', failed), null);
  }
  assert.equal(nextAfterLocalFailure(startQueue(['x', 'c', 'y'], 'c', 'one'), 'c', failed), null);
  assert.equal(nextAfterLocalFailure(startQueue(['c'], 'c', 'all'), 'c', failed), null);
  for (const mode of ['all', 'off', 'one'] satisfies Repeat[]) {
    assert.equal(nextAfterLocalFailure(startQueue(['a', 'b', 'c'], 'a', mode), 'c', failed), null);
  }
});

test('manual selection, preload, radio, permission, abort, and network errors do not skip a local queue', () => {
  const active = local('a');
  assert.equal(claimLocalFailure(local('b'), active, 4), undefined);
  const paused = { ...local('a'), requested: false };
  assert.equal(claimLocalFailure(paused, paused, 3), undefined);
  const station = { ...active, track: { id: 'station', online: { source: 'broadcast' } } };
  assert.equal(claimLocalFailure(station, station, 4), undefined);
  for (const [code, name] of [[undefined, 'AbortError'], [3, 'NotAllowedError'], [2, undefined], [1, 'NotSupportedError']] as const) {
    assert.equal(claimLocalFailure(active, active, code, name), undefined);
  }
  assert.equal(active.requested, true);
});

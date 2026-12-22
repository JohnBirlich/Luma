import assert from 'node:assert/strict';
import test from 'node:test';
import { createPlaybackClock } from '../src/player/playbackClock.ts';

test('timeline subscribers receive precise playback ticks, seeks and resets only on change', () => {
  const clock = createPlaybackClock();
  const a: number[] = [];
  const b: number[] = [];
  const stopA = clock.subscribe(() => a.push(clock.read()));
  const stopB = clock.subscribe(() => b.push(clock.read()));
  for (const time of [0, 0.125, 0.125, NaN, -1, 21.75, 4.5]) clock.publish(time);
  stopA();
  clock.publish(0);
  stopB();
  clock.publish(1);
  assert.deepEqual(a, [0.125, 21.75, 4.5]);
  assert.deepEqual(b, [0.125, 21.75, 4.5, 0]);
  assert.equal(clock.read(), 1);
});

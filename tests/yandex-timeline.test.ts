import assert from 'node:assert/strict';
import test from 'node:test';
import { YandexTimelineGuard, yandexSameIdentity } from '../electron/yandex-timeline.js';
import type { WebProbeResult } from '../electron/web-player.js';

const sample = (title: string, duration?: number, position?: number, timingSource?: WebProbeResult['timingSource']): WebProbeResult => ({
  host: 'music.yandex.ru', title, artist: 'Artist', artwork: [], playing: false, duration, position, timingSource,
  mediaSeekable: true, controls: { progress: { left: 10, width: 100, y: 20 }, next: { x: 50, y: 20 } },
});

test('Yandex withholds the old clock and seek capability on a new title before audio is ready', () => {
  const guard = new YandexTimelineGuard();
  guard.observe(sample('Old', 89.7, 23, 'media'), 1);
  const oldDom = sample('New', 90, 23, 'text');
  for (const result of [guard.check(oldDom, 1), guard.observe(oldDom, 1), guard.observe(sample('New'), 1), guard.check(oldDom, 1)]) {
    assert.equal(result.title, 'New');
    assert.equal(result.duration, undefined);
    assert.equal(result.position, undefined);
    assert.equal(result.mediaSeekable, undefined);
    assert.equal(result.controls.progress, undefined);
    assert.ok(result.controls.next);
  }
  assert.equal(guard.observe(sample('New', 217.7, 0.1, 'media'), 1).duration, 217.7);
  assert.equal(guard.check(sample('New', 218, 112, 'text'), 1).position, 112);
});

test('Yandex still accepts legitimate fallback timing and resets memory on document replacement', () => {
  const guard = new YandexTimelineGuard();
  assert.equal(guard.observe(sample('First', 90, 15, 'text'), 1).position, 15);
  assert.equal(guard.observe(sample('First', 90, 30, 'text'), 1).position, 30);
  assert.equal(guard.observe(sample('Same length, restarted', 90, 0, 'text'), 1).duration, 90);
  assert.equal(guard.observe(sample('Different length', 130, 5, 'text'), 1).duration, 130);
  assert.equal(guard.observe(sample('New document', 130, 5, 'text'), 2).duration, 130);
});

test('Yandex track comparison tolerates one missing link, not two different known links', () => {
  const value = { title: 'Track', artist: 'Artist' };
  assert.equal(yandexSameIdentity({ ...value, titleLink: 'a' }, value), true);
  assert.equal(yandexSameIdentity({ ...value, titleLink: 'a' }, { ...value, titleLink: 'b' }), false);
  assert.equal(yandexSameIdentity(value, { ...value, title: 'Different' }), false);
});

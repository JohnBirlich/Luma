import assert from 'node:assert/strict';
import test from 'node:test';
import { LocalPlaybackStatistics } from '../src/shared/local-playback-stats';
import { initialVkPlaybackStatistics, observeVkPlaybackStatistics } from '../src/shared/vk-playback-stats';
import type { VkStatisticsView } from '../src/shared/vk-playback-stats';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} vs ${b}`);

test('a local deck starts once across pause and buffering, then natural repeat starts again', () => {
  const clock = new LocalPlaybackStatistics();
  assert.equal(clock.start(true), true);
  assert.equal(clock.start(true), false);
  assert.equal(clock.flush(), 0);
  assert.equal(clock.start(true), false);
  assert.equal(clock.end(), 0);
  assert.equal(clock.start(true), true);
  assert.equal(new LocalPlaybackStatistics().start(true), true, 'switching away and back loads a new deck');
  assert.equal(new LocalPlaybackStatistics().start(false), false, 'radio is not a track start');
});

test('fractional local intervals flush on interruption and do not charge seek, stalled or suspended time', () => {
  const clock = new LocalPlaybackStatistics();
  clock.sample(0, 1000, 1);
  clock.sample(.43, 1500, 1);
  near(clock.flush(), .43);
  near(clock.flush(), 0);
  clock.sample(.43, 4000, 1);
  clock.sample(.43, 4200, 1);
  clock.sample(30, 4400, 1);
  clock.sample(30.2, 4600, 1);
  clock.sample(31.3, 10_000, 1);
  near(clock.end(), .2);
});

test('local duration accrues wall seconds, not twice the time at 2x, and periodically flushes', () => {
  const clock = new LocalPlaybackStatistics();
  clock.sample(2, 1000, 2);
  clock.sample(4, 2000, 2);
  near(clock.sample(6, 3000, 2), 2);
  clock.sample(6.6, 3300, 2);
  near(clock.flush(), .3);
});

const vkView = (position: number, playing: boolean, readAt: number, title = 'One', id = 1): VkStatisticsView => ({
  id, resetting: false,
  state: { phase: 'ready', host: 'vk.ru', back: false, signIn: false, playbackReadAt: readAt, track: {
    playing, title, artist: 'Artist', previous: true, toggle: true, next: true,
    timeline: { position, duration: 100, seek: true },
  } },
});

test('VK pause flushes the short final advance and same-track resume does not double count', () => {
  const first = observeVkPlaybackStatistics(initialVkPlaybackStatistics, vkView(1, true, 100), 200);
  assert.equal(first.starts, 1);
  const cover = observeVkPlaybackStatistics(first.current, vkView(1, true, 100), 300);
  assert.equal(cover.milliseconds, 0);
  const pause = observeVkPlaybackStatistics(cover.current, vkView(1.3, false, 500), 640);
  near(pause.milliseconds, 300);
  const resume = observeVkPlaybackStatistics(pause.current, vkView(1.3, true, 1600), 1700);
  assert.equal(resume.starts, 0);
  assert.equal(resume.milliseconds, 0);
  const next = observeVkPlaybackStatistics(resume.current, vkView(0, true, 2000, 'Two'), 2100);
  assert.equal(next.starts, 1);
  assert.equal(next.milliseconds, 400);
});

test('VK does not bill unknown/sleep gaps or a seek at pause; a replacement guest can start anew', () => {
  const first = observeVkPlaybackStatistics(initialVkPlaybackStatistics, vkView(1, true, 100), 200);
  const pause = observeVkPlaybackStatistics(first.current, vkView(90, false, 500), 600);
  assert.equal(pause.milliseconds, 0);
  const resumed = observeVkPlaybackStatistics(pause.current, vkView(90, true, 1200), 1300);
  const lost = observeVkPlaybackStatistics(resumed.current, undefined, 2300);
  const after = observeVkPlaybackStatistics(lost.current, vkView(90, true, 8000), 9000);
  assert.equal(after.starts, 0);
  assert.equal(after.milliseconds, 0);
  const otherGuest = observeVkPlaybackStatistics(after.current, vkView(90, true, 8100, 'One', 2), 9100);
  assert.equal(otherGuest.starts, 1);
  assert.equal(otherGuest.milliseconds, 0);
});

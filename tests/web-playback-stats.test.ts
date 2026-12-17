import assert from 'node:assert/strict';
import test from 'node:test';
import { readListeningStats } from '../src/player/preferences';
import { initialWebPlaybackClock, observeWebPlayback } from '../src/shared/web-playback-stats';
import type { WebPlaybackClock } from '../src/shared/web-playback-stats';
import { webTrackLink } from '../src/shared/web-site';
import type { WebNowPlaying } from '../src/shared/web-site';

const first: WebNowPlaying = { title: 'A', artist: 'Artist', playing: true, position: 0, duration: 100 };
const snap = (clock: WebPlaybackClock, at: number, track = first, audible = true, guest = 1) =>
  observeWebPlayback(clock, { at, audible, guest }, track);

test('counts discrete starts across pauses, repeated cover updates, and returning to an earlier song', () => {
  let reading = snap(initialWebPlaybackClock, 1_000);
  assert.equal(reading.starts, 1);
  reading = snap(reading.clock, 1_000, { ...first, link: 'https://music.yandex.ru/album/123/track/456' });
  assert.equal(reading.starts, 0);
  assert.equal(reading.milliseconds, 0);
  reading = snap(reading.clock, 2_100, { ...first, playing: false }, false);
  assert.equal(reading.milliseconds, 0);
  reading = snap(reading.clock, 3_300);
  assert.equal(reading.starts, 0, 'resuming a paused song is not another start');
  reading = snap(reading.clock, 4_510, { ...first, position: 1.2 });
  assert.equal(reading.milliseconds, 1_210);
  reading = snap(reading.clock, 5_800, { ...first, title: 'B' });
  assert.equal(reading.starts, 1);
  assert.equal(reading.milliseconds, 1_290, 'sound continued across the track transition');
  assert.equal(snap(reading.clock, 7_000).starts, 1);
});

test('stalled, muted, sleeping and missing observations never invent audible time', () => {
  let reading = snap(initialWebPlaybackClock, 1_000, first, false);
  assert.equal(reading.starts, 0, 'a stale pause button does not confirm a start');
  reading = snap(reading.clock, 2_200, { ...first, position: 1.2 }, false);
  assert.equal(reading.starts, 1, 'a muted but progressing track started');
  assert.equal(reading.milliseconds, 0, 'it is not audible');
  reading = snap(reading.clock, 3_400, { ...first, position: 97 });
  assert.equal(reading.milliseconds, 0, 'seeking does not add the playhead delta');
  reading = snap(reading.clock, 8_000, { ...first, position: 98 });
  assert.equal(reading.milliseconds, 0, 'gap after suspension is not billable');
  reading = observeWebPlayback(reading.clock);
  reading = snap(reading.clock, 9_000, { ...first, position: 99 });
  assert.equal(reading.milliseconds, 0, 'missing reading closes the bracket');
  assert.equal(reading.starts, 0, 'temporarily missing samples do not replay the same track');
  assert.equal(snap(reading.clock, 10_000, first, true, 2).starts, 1, 'an entirely new guest is a new session');
});

test('a plausible audible repeat-one wrap starts another play, unlike an unrelated seek', () => {
  const track = { ...first, repeat: 'one' as const };
  const last = snap(initialWebPlaybackClock, 1_000, { ...track, position: 99.3 });
  assert.equal(snap(last.clock, 2_200, { ...track, position: 0.5 }).starts, 1);
  assert.equal(snap(last.clock, 2_200, { ...track, position: 50 }).starts, 0);
});
test('separate provider clocks never share starts or seconds', () => {
  const spotify = snap(initialWebPlaybackClock, 1_000, first, true, 1);
  const yandex = snap(initialWebPlaybackClock, 2_000, first, true, 2);
  assert.equal(spotify.starts, 1);
  assert.equal(yandex.starts, 1);
  assert.equal(snap(spotify.clock, 2_200, first, true, 1).milliseconds, 1_200);
  assert.equal(snap(yandex.clock, 2_900, first, true, 2).milliseconds, 900);
  const stored = readListeningStats({ yandexSeconds: 1.22222, spotifySeconds: 1.91111, seconds: 3.13333 });
  assert.deepEqual([stored.yandexSeconds, stored.spotifySeconds, stored.seconds], [1.222, 1.911, 3.133]);
});

test('share addresses are canonical track links, with no tracking or unrelated content', () => {
  const spotify = 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT';
  const yandex = 'https://music.yandex.ru/album/231/track/789';
  assert.equal(webTrackLink('spotify', spotify.replace('/track/', '/intl-ru/track/') + '/?si=secret#discard'), spotify);
  assert.equal(webTrackLink('yandex', yandex + '?from=secret#discard'), yandex);
  assert.equal(webTrackLink('spotify', yandex), undefined);
  assert.equal(webTrackLink('yandex', spotify), undefined);
  for (const value of [
    'https://open.spotify.com/', 'https://open.spotify.com/album/4cOdK2wGLETKBW3PvgPWqT',
    'https://open.spotify.com/playlist/4cOdK2wGLETKBW3PvgPWqT', 'spotify:track:4cOdK2wGLETKBW3PvgPWqT',
    'https://open.spotify.com.bad.example/track/4cOdK2wGLETKBW3PvgPWqT',
    'https://x@y.open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT',
    'https://open.spotify.com:8443/track/4cOdK2wGLETKBW3PvgPWqT',
  ]) assert.equal(webTrackLink('spotify', value), undefined, value);
  for (const value of ['https://music.yandex.ru/home', 'https://music.yandex.ru/album/1',
    'https://passport.yandex.ru/album/1/track/2', 'https://music.yandex.ru/users/test/playlists/1']) {
    assert.equal(webTrackLink('yandex', value), undefined, value);
  }
});

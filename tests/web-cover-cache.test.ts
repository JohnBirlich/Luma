import assert from 'node:assert/strict';
import test from 'node:test';
import { WebCoverCache, readWebCover, sameWebCoverTrack, webCoverTrackIdentity, webCoverCandidates } from '../electron/web-cover-cache.js';

test('a temporary missing cover can retain only the same Yandex recording', () => {
  const track = { title: 'Credo', artist: 'Zivert', duration: 190, link: 'https://music.yandex.ru/album/1/track/1' };
  assert.ok(sameWebCoverTrack(track, { ...track, duration: undefined }));
  assert.ok(sameWebCoverTrack(track, { ...track, duration: 190.4, link: undefined }));
  assert.equal(sameWebCoverTrack(track, { ...track, link: 'https://music.yandex.ru/album/1/track/2' }), false);
  assert.equal(sameWebCoverTrack(track, { ...track, artist: 'Wiwo, Zivert' }), false);
  assert.equal(sameWebCoverTrack(track, { ...track, title: 'Credo (Italian Version)' }), false);
  assert.equal(sameWebCoverTrack(track, { ...track, link: undefined, duration: 192 }), false);
  assert.equal(sameWebCoverTrack(track, { ...track, link: undefined, duration: undefined }), false);
});

const image = (size: number) => ({ mime: 'image/png', bytes: new Uint8Array(size) });

test('web artwork evicts least recently used data by bytes and keeps the remaining site on reset', () => {
  const cache = new WebCoverCache(8, 4);
  cache.put('yandex', 'first', image(4));
  cache.put('spotify', 'second', image(4));
  assert.equal(cache.get('first')?.bytes.length, 4);
  cache.put('spotify', 'third', image(4));
  assert.equal(cache.get('second'), undefined);
  assert.equal(cache.put('spotify', 'large', image(9)), false);
  cache.deleteSite('spotify');
  assert.equal(cache.get('third'), undefined);
  assert.ok(cache.get('first'));
});

test('web artwork caps tiny entries and accounts for overwrites', () => {
  const cache = new WebCoverCache(8, 2);
  cache.put('yandex', 'a', image(5));
  cache.put('yandex', 'a', image(1));
  cache.put('spotify', 'b', image(5));
  assert.ok(cache.get('a'));
  cache.put('yandex', 'c', image(1));
  assert.equal(cache.get('b'), undefined);
  assert.ok(cache.get('a'));
  assert.ok(cache.get('c'));
});

test('artwork streaming enforces the real limit even without a content length', async () => {
  let cancelled = false;
  const bytes = new ReadableStream<Uint8Array>({
    pull(controller) { controller.enqueue(new Uint8Array(4)); },
    cancel() { cancelled = true; },
  });
  assert.equal(await readWebCover(new Response(bytes, { headers: { 'Content-Type': 'image/webp' } }), 7), undefined);
  assert.equal(cancelled, true);
  assert.deepEqual(await readWebCover(new Response(new Uint8Array([1, 2]), { headers: { 'Content-Type': 'image/png' } }), 2),
    { mime: 'image/png', bytes: new Uint8Array([1, 2]) });
  assert.equal(await readWebCover(new Response('bad', { headers: { 'Content-Type': 'text/html' } })), undefined);
});

test('Yandex cover size upgrades only the primary trusted artwork without changing its identity', () => {
  const small = 'https://music-avatars.music.yandex.net/get-music-content/42/album-art/100x100';
  const full = small.replace('/100x100', '/600x600');
  const large = small.replace('/100x100', '/1000x1000');
  const old = 'https://avatars.mds.yandex.net/get-music-misc/42/album-other/200x200';
  const other = 'https://unexpected.invalid/get-music-content/42/album-art/100x100';
  const spotify = 'https://i.scdn.co/image/luma-fixture';
  assert.deepEqual(webCoverCandidates([other, small, old, full, small], 'yandex'), [full, small, old]);
  assert.deepEqual(webCoverCandidates([old], 'yandex'), [old.replace('/200x200', '/600x600'), old]);
  const canonical = small.replace('music-avatars.music.yandex.net', 'avatars.yandex.net');
  assert.deepEqual(webCoverCandidates([canonical], 'yandex'), [canonical.replace('/100x100', '/600x600'), canonical]);
  const avatar = canonical.replace('/get-music-content/', '/get-account/');
  assert.deepEqual(webCoverCandidates([avatar], 'yandex'), [avatar]);
  assert.deepEqual(webCoverCandidates([large, small], 'yandex'), [large, small]);
  assert.deepEqual(webCoverCandidates([small.replace('100x100', '100x300')], 'yandex'), [small.replace('100x100', '100x300')]);
  assert.deepEqual(webCoverCandidates([small + '?variant=1', other], 'yandex'), []);
  assert.deepEqual(webCoverCandidates([spotify, small], 'spotify'), [spotify]);
});

test('incomplete Yandex observations are unknown, not a confirmed change', () => {
  const a = { title: 'Same title', artist: 'Same artist', duration: 190, link: 'https://music.yandex.ru/album/1/track/1' };
  const partial = { title: a.title, artist: a.artist };
  assert.equal(webCoverTrackIdentity(a, partial), 'unknown');
  assert.equal(webCoverTrackIdentity(a, { ...a, artist: '' }), 'unknown');
  assert.equal(webCoverTrackIdentity(a, { ...partial, duration: 190.4 }), 'same');
  assert.equal(webCoverTrackIdentity(a, { ...partial, duration: 192 }), 'different');
  assert.equal(webCoverTrackIdentity(a, { ...a, link: 'https://music.yandex.ru/album/1/track/2' }), 'different');
  assert.equal(webCoverTrackIdentity(a, { ...partial, title: 'Different title' }), 'different');
});
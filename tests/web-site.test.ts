import assert from 'node:assert/strict';
import test from 'node:test';
import { readWebAction, readWebBounds, readWebListens, readWebNowPlaying, readWebSite, rememberWebListen, WEB_COVER_ROUTE, webCoverUrl, webSiteUrl } from '../src/shared/web-site';

test('only the two shipped services are addressable', () => {
  assert.equal(readWebSite('yandex'), 'yandex');
  assert.equal(readWebSite('spotify'), 'spotify');
  for (const value of ['vk', '', null, undefined, 7, 'Yandex']) assert.equal(readWebSite(value), undefined);
});

test('a guest address must be one of the service hosts, over https, without tricks', () => {
  assert.equal(webSiteUrl('yandex', 'https://music.yandex.ru/home'), 'https://music.yandex.ru/home');
  assert.equal(webSiteUrl('yandex', 'https://passport.yandex.ru/auth'), 'https://passport.yandex.ru/auth');
  assert.equal(webSiteUrl('spotify', 'https://open.spotify.com/collection/tracks'), 'https://open.spotify.com/collection/tracks');
  for (const bad of ['http://music.yandex.ru/', 'https://evil.example/music.yandex.ru', 'https://music.yandex.ru:8443/',
    'https://user:pass@music.yandex.ru/', 'https://music.yandex.ru/#frag', 'javascript:alert(1)', 'https://open.spotify.com.evil.example/']) {
    assert.equal(webSiteUrl('yandex', bad), undefined, bad);
  }
});

test('bounds are rounded, clamped and refused when unusable', () => {
  assert.deepEqual(readWebBounds({ x: -8, y: 12.4, width: 640, height: 480 }), { x: 0, y: 12, width: 640, height: 480 });
  assert.equal(readWebBounds({ x: 0, y: 0, width: 40, height: 480 }), null);
  assert.equal(readWebBounds(null), null);
  assert.equal(readWebBounds({ x: 0, y: 0, width: Number.NaN, height: 480 }), undefined);
  assert.equal(readWebBounds('wide'), undefined);
});

test('the mirrored track keeps only bounded text and plausible seconds', () => {
  assert.deepEqual(readWebNowPlaying({ title: '  Судно\t\n', artist: 'Молчат\u0000 Дома', playing: true, position: 12.34, duration: 200.04 }),
    { title: 'Судно', artist: 'Молчат Дома', playing: true, position: 12.3, duration: 200 });
  assert.equal(readWebNowPlaying({ title: '   ' }), undefined);
  assert.equal(readWebNowPlaying(null), undefined);
  assert.deepEqual(readWebNowPlaying({ title: 'Трек', playing: false, position: -1, duration: 0 }),
    { title: 'Трек', artist: '', playing: false });
  assert.equal(readWebNowPlaying({ title: 'x'.repeat(400) })?.title.length, 160);
});

test('only known actions reach the guest console', () => {
  for (const action of ['previous', 'toggle', 'next', 'seek', 'back', 'reload', 'home']) assert.equal(readWebAction(action), action);
  for (const value of ['play', 'eval', '', null, 42]) assert.equal(readWebAction(value), undefined);
});

test('covers stay on the app protocol and keep an opaque id', () => {
  const url = webCoverUrl('2f1c1b30-3a6e-4a53-9d09-8a3b50f0a1c1');
  assert.equal(url, 'luma://app/media/web-cover/2f1c1b30-3a6e-4a53-9d09-8a3b50f0a1c1');
  const route = WEB_COVER_ROUTE.exec(new URL(url).pathname);
  assert.equal(route?.[1], '2f1c1b30-3a6e-4a53-9d09-8a3b50f0a1c1');
  assert.equal(WEB_COVER_ROUTE.test('/media/web-cover/../../etc'), false);
});

test('web listens are sanitised, deduplicated and capped', () => {
  const read = readWebListens([
    { site: 'yandex', title: 'Судно', artist: 'Молчат Дома', at: 5, cover: webCoverUrl('2f1c1b30-3a6e-4a53-9d09-8a3b50f0a1c1') },
    { site: 'vk', title: 'Чужой сервис', at: 3 },
    { site: 'spotify', title: '   ', at: 2 },
    { site: 'spotify', title: 'Levitating', artist: 'Dua Lipa', at: -1, cover: 'https://evil.example/x.png' },
  ]);
  assert.equal(read.length, 2);
  assert.equal(read[0].cover, webCoverUrl('2f1c1b30-3a6e-4a53-9d09-8a3b50f0a1c1'));
  assert.equal(read[1].cover, undefined);
  assert.equal(read[1].at, 0);

  const first = rememberWebListen(read, { site: 'spotify', title: 'Levitating', artist: 'Dua Lipa', at: 9 });
  assert.equal(first.length, 2, 'the same listen is not duplicated');
  assert.equal(first[0].at, 9, 'the newest record leads the list');
  const second = rememberWebListen(first, { site: 'spotify', title: 'levitating', artist: 'dua lipa', at: 10 });
  assert.equal(second, first, 'an unchanged head returns the very same list');
  const many = Array.from({ length: 80 }, (_, index) => ({ site: 'yandex' as const, title: `Трек ${index}`, artist: '', at: index }));
  assert.equal(readWebListens(many).length, 60);
});

import assert from 'node:assert/strict';
import { nextPlayerWarning, spotifyAppHandoff, spotifyBrowserUrl, webItemUrl, webPlayerUrl } from '../src/shared/web-site.js';
import test from 'node:test';
import { readWebAction, readWebBounds, readWebFailure, readWebListens, readWebNowPlaying, readWebSite, rememberWebListen, WEB_COVER_ROUTE, webCoverUrl, webSiteUrl } from '../src/shared/web-site';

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

test('explicit web items stay in their provider; Spotify app handoff is never a playable document', () => {
  const spotify = 'https://open.spotify.com/playlist/37i9dQZF1DZ06evO21tBya';
  const handoff = spotify + '?go=1&sp_cid=private&fallback=getapp&app_open_trigger=user_action';
  const yandex = 'https://music.yandex.ru/album/42/track/51';
  assert.equal(webItemUrl('spotify', handoff), spotify);
  assert.equal(webItemUrl('yandex', yandex + '?utm_source=test'), yandex);
  assert.equal(webItemUrl('spotify', yandex), undefined);
  assert.equal(webItemUrl('yandex', spotify), undefined);
  assert.equal(webItemUrl('spotify', 'https://accounts.spotify.com/login'), undefined);
  assert.equal(spotifyAppHandoff(handoff), true);
  assert.equal(spotifyAppHandoff(spotify), false);
  assert.equal(spotifyAppHandoff(spotify + '?fallback=getapp'), false);
  assert.equal(spotifyAppHandoff(handoff.replace('open.spotify.com', 'open.spotify.com.evil.invalid')), false);
  assert.equal(webPlayerUrl('spotify', handoff), undefined);
  assert.equal(webPlayerUrl('spotify', spotify)?.href, spotify);
  assert.equal(spotifyBrowserUrl(handoff), spotify);
  assert.equal(spotifyBrowserUrl('https://accounts.spotify.com/login?token=private'), 'https://open.spotify.com/');
});

test('bounds are rounded, clamped and refused when unusable', () => {
  assert.deepEqual(readWebBounds({ x: -8, y: 12.4, width: 640, height: 480 }), { x: 0, y: 12, width: 640, height: 480 });
  // The window's zoom is applied here, so the native view covers exactly what the pane shows.
  assert.deepEqual(readWebBounds({ x: 10, y: 20, width: 640, height: 480 }, 1.25), { x: 13, y: 25, width: 800, height: 600 });
  assert.deepEqual(readWebBounds({ x: 10, y: 20, width: 640, height: 480 }, 0), { x: 10, y: 20, width: 640, height: 480 });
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
  assert.equal(readWebNowPlaying({ title: 'Трек', link: 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT' })?.link,
    'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT');
  for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'not a url', 42]) {
    assert.equal(readWebNowPlaying({ title: 'Трек', link: bad })?.link, undefined, String(bad));
  }
  assert.equal(readWebNowPlaying({ title: 'x'.repeat(400) })?.title.length, 160);
});

test('only known actions reach the guest console', () => {
  for (const action of ['previous', 'toggle', 'next', 'play', 'pause', 'seek', 'back', 'reload', 'home', 'login']) assert.equal(readWebAction(action), action);
  // Each site's own switches travel the same way: Luma only presses what the page renders.
  for (const action of ['like', 'dislike', 'favorite', 'shuffle', 'repeat']) assert.equal(readWebAction(action), action);
  for (const value of ['eval', '', null, 42]) assert.equal(readWebAction(value), undefined);
});

test('the switched marks of the playing service survive only as booleans', () => {
  assert.deepEqual(readWebNowPlaying({ title: 'Трек', playing: true, liked: true, disliked: false, shuffle: true, repeat: 'all' }),
    { title: 'Трек', artist: '', playing: true, liked: true, disliked: false, shuffle: true, repeat: 'all' });
  // A site that renders no switch leaves the field out, so the dock offers nothing dead.
  assert.deepEqual(readWebNowPlaying({ title: 'Трек', playing: true, liked: 'yes', repeat: 'sometimes', favorite: 1 }),
    { title: 'Трек', artist: '', playing: true });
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

test('each service is driven by its own player markup', async () => {
  const { readWebProbe, webInspectScript } = await import('../electron/web-player');
  const yandex = webInspectScript('yandex');
  const spotify = webInspectScript('spotify');
  assert.match(yandex, /PlayerBar/u);
  assert.match(yandex, /Пауза/u);
  assert.match(spotify, /control-button-playpause/u);
  assert.match(spotify, /progress-bar/u);
  assert.notEqual(yandex, spotify, 'the two sites never share one selector set');

  const read = readWebProbe({
    host: 'music.yandex.ru', title: ' Судно ', artist: 'Молчат Дома', playing: true, position: 12.5, duration: 210,
    controls: {
      toggle: { x: 640, y: 700 }, previous: { x: 600, y: 700 },
      next: { x: 700.4, y: 700 }, progress: { left: 100, width: 800, y: 720 },
    },
  });
  assert.deepEqual(read?.controls, {
    toggle: { x: 640, y: 700 }, previous: { x: 600, y: 700 }, next: { x: 700, y: 700 }, progress: { left: 100, width: 800, y: 720 },
  });
  const guarded = readWebProbe({ host: 'open.spotify.com', controls: {
    toggle: { x: -5, y: 10 }, progress: { left: 10, width: 4, y: 10 }, next: 'click', previous: null,
  } });
  assert.deepEqual(guarded?.controls, {}, 'offscreen points and tiny bars are refused');
});

test('a failed pane keeps the code, not the address the browser appended', () => {
  assert.equal(readWebFailure(-105, 'ERR_NAME_NOT_RESOLVED (-105) loading https://open.spotify.com/'),
    '-105 ERR_NAME_NOT_RESOLVED');
  assert.equal(readWebFailure(-2, 'ERR_FAILED'), '-2 ERR_FAILED');
  assert.equal(readWebFailure(undefined, 'net::ERR_INTERNET_DISCONNECTED'), 'net::ERR_INTERNET_DISCONNECTED');
  assert.equal(readWebFailure(undefined, undefined), 'load failed');
  assert.ok(readWebFailure(-3, 'x'.repeat(400)).length <= 130);
});

test('a service that stopped rendering its player is reported once, not retried in silence', () => {
  // A single empty reading is a reload or a track change, not a redesign.
  let watch = nextPlayerWarning({ silent: 0 }, { found: false }, 1_000).watch;
  assert.deepEqual(watch, { silent: 1, since: 1_000 });
  let answer = nextPlayerWarning(watch, { found: false }, 2_000);
  assert.equal(answer.warn, undefined, 'two readings are still normal');
  watch = answer.watch;
  // Four readings within a couple of seconds are a page that is still settling.
  watch = nextPlayerWarning(watch, { found: false }, 3_000).watch;
  answer = nextPlayerWarning(watch, { found: false }, 3_500);
  assert.equal(answer.warn, undefined, 'four quick readings are not twelve seconds');

  // The same four readings spread over the threshold do mean a changed interface.
  watch = { silent: 0 };
  let now = 10_000;
  for (let index = 0; index < 3; index++) { watch = nextPlayerWarning(watch, { found: false }, now).watch; now += 4_000; }
  answer = nextPlayerWarning(watch, { found: false }, now);
  assert.equal(answer.warn, 'player-missing');
  assert.deepEqual(answer.watch, { silent: 4, since: 10_000 });

  // Finding a player clears the count and the warning.
  assert.deepEqual(nextPlayerWarning(answer.watch, { found: true }, now).watch, { silent: 0 });
  assert.equal(nextPlayerWarning(answer.watch, { found: true }, now).warn, undefined);

  // A probe that did not answer at all is not evidence either way.
  const settled = nextPlayerWarning({ silent: 0 }, { found: false }, 1_000).watch;
  assert.deepEqual(nextPlayerWarning(settled, undefined, 2_000), { watch: settled });
  const stale = { silent: 4, since: 0 };
  assert.equal(nextPlayerWarning(stale, undefined, 20_000).warn, 'player-missing', 'the warning stays while nothing answers');
});

test('the player warning needs both four readings and twelve seconds, and nothing less', () => {
  const empty = { found: false } as const;
  const collect = (readings: number, step: number, start = 0) => {
    let watch: { silent: number; since?: number } = { silent: 0 };
    let warn: string | undefined;
    for (let index = 0; index < readings; index++) {
      const answer = nextPlayerWarning(watch, empty, start + index * step);
      watch = answer.watch;
      warn = answer.warn ?? warn;
    }
    return { watch, warn };
  };

  // The number of readings alone is not enough, however long the page stays open…
  assert.equal(collect(3, 60_000).warn, undefined, 'three readings over two minutes are a paused page');
  assert.equal(collect(4, 1_000).warn, undefined, 'four readings in three seconds are a slow page');
  // …and the time alone is not enough either.
  assert.equal(collect(2, 30_000).warn, undefined, 'two readings over thirty seconds are not enough');

  // Exactly at the boundary the warning appears; one millisecond earlier it does not.
  assert.equal(collect(4, 4_000).warn, 'player-missing', '4 readings × 4 s = 12 s');
  let watch = { silent: 0 } as { silent: number; since?: number };
  for (let index = 0; index < 3; index++) watch = nextPlayerWarning(watch, empty, index * 4_000).watch;
  assert.equal(nextPlayerWarning(watch, empty, 11_999).warn, undefined, '11 999 ms is not twelve seconds');
  assert.equal(nextPlayerWarning(watch, empty, 12_000).warn, 'player-missing');
});

test('a found player resets the counter, and the next silence starts from zero', () => {
  let watch = { silent: 0 } as { silent: number; since?: number };
  for (let index = 0; index < 4; index++) watch = nextPlayerWarning(watch, { found: false }, index * 4_000).watch;
  assert.equal(nextPlayerWarning(watch, { found: false }, 12_000).warn, 'player-missing');
  // The player answered: the warning is gone and the start time goes with it.
  const answered = nextPlayerWarning(watch, { found: true }, 13_000);
  assert.deepEqual(answered.watch, { silent: 0 });
  assert.equal(answered.warn, undefined);
  // One empty reading after that must not bring the warning straight back.
  const again = nextPlayerWarning(answered.watch, { found: false }, 14_000);
  assert.deepEqual(again.watch, { silent: 1, since: 14_000 });
  assert.equal(again.warn, undefined);
});

test('the warning is reported once per silence, not on every failed reading', () => {
  let watch = { silent: 0 } as { silent: number; since?: number };
  for (let index = 0; index < 4; index++) watch = nextPlayerWarning(watch, { found: false }, index * 4_000).watch;
  const first = nextPlayerWarning(watch, { found: false }, 12_000);
  assert.equal(first.warn, 'player-missing');
  // The host publishes a state change only when the value differs, so a repeated warn means
  // the pane keeps its single message instead of re-showing it on every poll.
  const second = nextPlayerWarning(first.watch, { found: false }, 16_000);
  assert.equal(second.warn, first.warn);
  assert.equal(first.watch.silent, 5);
  assert.equal(second.watch.silent, 6, 'the counter keeps counting, so recovery is measurable');
});

test('a reload clears the warning and starts the count over', () => {
  const stale = { silent: 9, since: 1_000 };
  const reloaded = nextPlayerWarning(stale, 'reload', 50_000);
  assert.deepEqual(reloaded.watch, { silent: 0 });
  assert.equal(reloaded.warn, undefined, 'a page that is loading again is not broken');
  // After the reload the same rule applies: three readings, however slow, are not a warning.
  let watch = reloaded.watch;
  for (let index = 0; index < 3; index++) watch = nextPlayerWarning(watch, { found: false }, 60_000 + index * 10_000).watch;
  assert.equal(nextPlayerWarning(watch, { found: false }, 90_000).warn, 'player-missing');
  assert.equal(watch.silent, 3);
});

test('web history only retains sanitized links to the listed provider’s specific track', () => {
  const spotify = 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT';
  const yandex = 'https://music.yandex.ru/album/42/track/51';
  const from = (link: string) => ({ site: 'yandex', artist: 'Artist', title: 'Track', at: 5, link });
  const result = readWebListens([
    from(yandex + '?tracking=private#fragment'),
    from('https://music.yandex.ru/album/42'),
    from(spotify),
    from('https://music.yandex.ru.evil.invalid/album/42/track/51'),
    { ...from(spotify + '?si=private'), site: 'spotify' },
  ]);
  assert.deepEqual(result.map(({ link }) => link), [yandex, undefined, undefined, undefined, spotify]);
});

test('late link and cover enrich a listen without adding a duplicate or resetting its time', () => {
  const first = { site: 'yandex' as const, title: 'Credo', artist: 'Zivert', at: 5 };
  const link = 'https://music.yandex.ru/album/42/track/51';
  const cover = webCoverUrl('2f1c1b30-3a6e-4a53-9d09-8a3b50f0a1c1');
  const list = [first];
  const updated = rememberWebListen(list, { ...first, at: 8, link: link + '?utm_source=fixture', cover });
  assert.deepEqual(updated, [{ ...first, link, cover }]);
  assert.equal(rememberWebListen(updated, { ...first, at: 9 }), updated, 'missing later samples do not erase metadata');
  const other = rememberWebListen(updated, { ...first, at: 11, link: 'https://music.yandex.ru/album/42/track/53' });
  assert.equal(other.length, 2, 'distinct track links can distinguish recordings with the same displayed name');
  assert.equal(other[0].at, 11);
});

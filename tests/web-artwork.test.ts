import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { allowedWebCoverUrl } from '../electron/web-cover-cache.js';
import { readWebProbe, webInspectScript } from '../electron/web-player.js';
import type { WebSiteId } from '../src/shared/web-site.js';

const yandexArt = 'https://avatars.mds.yandex.net/get-music-content/42/track-a/100x100';
const spotifyArt = 'https://i.scdn.co/image/track-b';
const decoy = 'https://i.scdn.co/image/playlist';

function probe(site: WebSiteId, markup: string) {
  const { window } = new JSDOM(markup, { url: site === 'yandex' ? 'https://music.yandex.ru/' : 'https://open.spotify.com/', runScripts: 'outside-only' });
  window.HTMLElement.prototype.getBoundingClientRect = () => ({
    x: 8, y: 8, top: 8, bottom: 56, left: 8, right: 56, width: 48, height: 48, toJSON: () => ({}),
  });
  const session: { metadata?: { title: string; artist: string; artwork: { src: string }[] } } = {};
  Object.defineProperty(window.navigator, 'mediaSession', { value: session });
  const inspect = () => readWebProbe(JSON.parse(JSON.stringify(window.eval('const __name = (fn) => fn; ' + webInspectScript(site)))));
  return { window, session, inspect };
}

test('Yandex publishes a CSS-only active player cover, not an earlier catalogue cover', () => {
  const { window, session, inspect } = probe('yandex', `
    <main><img src="https://avatars.yandex.net/get-music-content/catalogue"></main>
    <section data-test-id="PLAYERBAR_DESKTOP">
      <a data-test-id="TRACK_TITLE" href="/album/1/track/40">Credo</a>
      <a href="/artist/51" aria-label="Артист Zivert">Zivert</a>
      <div aria-hidden="true" data-test-id="PLAYERBAR_DESKTOP_COVER_CONTAINER" style="background-image:url(//avatars.mds.yandex.net/get-music-content/42/track-a/100x100)"></div>
    </section>`);
  try {
    assert.deepEqual(inspect()?.artwork, [yandexArt]);
    assert.equal(inspect()?.titleLink, 'https://music.yandex.ru/album/1/track/40');
    // A guest may briefly keep Media Session metadata from its previous track.
    session.metadata = { title: 'Credo', artist: 'Other artist', artwork: [{ src: decoy }] };
    assert.deepEqual(inspect()?.artwork, [yandexArt], 'the exact desktop card remains authoritative');
    assert.equal(inspect()?.artist, 'Zivert');
    session.metadata = { title: 'Credo', artist: 'Zivert', artwork: [{ src: yandexArt }] };
    assert.deepEqual(inspect()?.artwork, [yandexArt]);
  } finally { window.close(); }
});

test('Yandex desktop binds the rendered track version and credits to its responsive cover', () => {
  const img1x = 'https://avatars.mds.yandex.net/get-music-content/42/track-b/100x100';
  const img2x = img1x.replace('100x100', '200x200');
  const { window, session, inspect } = probe('yandex', `
    <main>
      <a data-test-id="TRACK_TITLE" href="/album/1/track/40">Credo</a>
      <div data-test-id="PLAYERBAR_DESKTOP_COVER_CONTAINER"><img src="${yandexArt}"></div>
    </main>
    <section data-test-id="PLAYERBAR_DESKTOP">
      <div data-test-id="PLAYERBAR_DESKTOP_COVER_CONTAINER">
        <img src="${img1x}" srcset="${img1x}, ${img2x} 2x">
      </div>
      <div class="TrackMeta_titleContainer_withVersion">
        <a data-test-id="TRACK_TITLE" href="/album/41848530/track/150876627?from=player"
          title="Credo (итальянская версия)"><span>Credo</span></a><span>(итальянская версия)</span>
      </div>
      <div class="TrackMeta_artists"><a href="/artist/42">Wiwo</a><a href="/artist/51">Zivert</a></div>
    </section>`);
  try {
    const image = window.document.querySelector('section img')!;
    Object.defineProperty(image, 'currentSrc', { configurable: true, value: img2x });
    session.metadata = { title: 'Credo', artist: 'Zivert', artwork: [{ src: yandexArt }] };
    assert.deepEqual(inspect()?.artwork, [img2x, img1x]);
    assert.equal(inspect()?.title, 'Credo (итальянская версия)');
    assert.equal(inspect()?.artist, 'Wiwo, Zivert');
    assert.equal(inspect()?.titleLink, 'https://music.yandex.ru/album/41848530/track/150876627');

    Object.defineProperty(image, 'currentSrc', { value: yandexArt });
    assert.deepEqual(inspect()?.artwork, [img1x, img2x], 'only the current card’s declared sources survive a late previous image');
    image.remove();
    assert.deepEqual(inspect()?.artwork, [], 'base-title Media Session data from the previous recording cannot fill a versioned card');
  } finally { window.close(); }
});

test('Yandex compact card accepts current srcset before Chromium replaces a stale decoded image', () => {
  const alternate = 'https://avatars.mds.yandex.net/get-music-content/42/track-c/200x200';
  const { window, session, inspect } = probe('yandex', `
    <section data-test-id="MOBILE_PLAYERBAR">
      <div class="PlayerBarMobile_coverContainer__a3JDF"><img srcset="${alternate} 2x"></div>
      <a data-test-id="TRACK_TITLE" href="/album/1/track/41" title="Credo">Credo</a>
      <span data-test-id="TRACK_VERSION"> (live)</span><a href="/artist/51">Zivert</a>
    </section>`);
  try {
    const image = window.document.querySelector('img')!;
    Object.defineProperty(image, 'currentSrc', { value: yandexArt });
    session.metadata = { title: 'Credo (live)', artist: 'Zivert', artwork: [{ src: yandexArt }] };
    assert.deepEqual(inspect()?.artwork, [alternate]);
    assert.equal(inspect()?.title, 'Credo (live)');
    assert.equal(inspect()?.titleLink, 'https://music.yandex.ru/album/1/track/41');
    image.remove();
    assert.deepEqual(inspect()?.artwork, [], 'even same-title stale Media Session artwork cannot fill an authoritative card');
  } finally { window.close(); }
});

test('Spotify reads the current declared artwork, not a loaded previous track or an unrelated playlist', () => {
  const { window, inspect } = probe('spotify', `
    <main><img data-testid="cover-art-image" src="${decoy}"></main>
    <footer data-testid="now-playing-bar"><div data-testid="now-playing-widget">
      <a data-testid="context-item-info-title" href="/track/1234567890123456789012">Track B</a>
      <span data-testid="context-item-info-artist">Artist</span>
      <img data-testid="cover-art-image" src="${spotifyArt}">
    </div></footer>`);
  try {
    const cover = window.document.querySelector('footer img')!;
    Object.defineProperty(cover, 'currentSrc', { value: 'https://i.scdn.co/image/track-a' });
    assert.deepEqual(inspect()?.artwork, [spotifyArt]);
    cover.remove();
    assert.deepEqual(inspect()?.artwork, []);
  } finally { window.close(); }
});

test('Spotify supports current Media Session artwork without a rendered cover', () => {
  const { window, session, inspect } = probe('spotify', '<img data-testid="cover-art-image" src="' + decoy + '">');
  try {
    session.metadata = { title: 'Track B', artist: 'Artist', artwork: [{ src: spotifyArt }] };
    assert.deepEqual(inspect()?.artwork, [spotifyArt]);
  } finally { window.close(); }
});

test('only exact HTTPS artwork-host and Yandex music-path rules are accepted', () => {
  assert.equal(allowedWebCoverUrl(yandexArt, 'yandex'), true);
  assert.equal(allowedWebCoverUrl(yandexArt, 'spotify'), false);
  assert.equal(allowedWebCoverUrl(spotifyArt, 'spotify'), true);
  for (const bad of [yandexArt.replace('https:', 'http:'), yandexArt.replace('.net/', '.net.evil.example/'),
    yandexArt.replace('.net/', '.net:123/'), yandexArt.replace('://', '://user:pass@'),
    yandexArt.replace('get-music-content', 'get-yapic'), yandexArt.replace('track-a', '%2fetc'),
    yandexArt + '?unsigned=1', 'https://music.yandex.ru.evil.example/cover.png']) {
    assert.equal(allowedWebCoverUrl(bad, 'yandex'), false, bad);
  }
});

test('Yandex production player without test IDs binds version, credits and music CDN to the exact track', () => {
  const first = 'https://music-avatars.music.yandex.net/get-music-content/42/album.a.1-1/100x100';
  const next = first.replace('album.a.1-1', 'other.a.2-1');
  const { window, session, inspect } = probe('yandex', `
    <section aria-labelledby="player-region" class="PlayerBarDesktopWithBackgroundProgressBar_root__demo">
      <div class="PlayerBarDesktopWithBackgroundProgressBar_coverContainer__demo"><img aria-hidden="true" src="${first}"></div>
      <div aria-hidden="true"><a class="Meta_albumLink__demo" href="/album/1/track/40"><span class="Meta_title__demo">Credo</span></a></div>
      <a href="/artist/51">Zivert</a><button aria-label="Воспроизведение"></button>
    </section>`);
  try {
    assert.equal(inspect()?.title, 'Credo');
    assert.ok(inspect()?.controls.toggle);
    assert.deepEqual(inspect()?.artwork, [first]);
    session.metadata = { title: 'Credo', artist: 'Zivert', artwork: [{ src: first }] };
    const title = window.document.querySelector('a')!;
    title.setAttribute('href', '/album/2/track/41');
    title.insertAdjacentHTML('afterend', '<span class="Meta_version__demo">&nbsp;итальянская версия</span>');
    window.document.querySelector('img')!.src = next;
    const updated = inspect();
    assert.equal(updated?.title, 'Credo итальянская версия');
    assert.equal(updated?.titleLink, 'https://music.yandex.ru/album/2/track/41');
    assert.deepEqual(updated?.artwork, [next]);
    assert.ok(allowedWebCoverUrl(next, 'yandex'));
    assert.equal(allowedWebCoverUrl(next, 'spotify'), false);
    for (const bad of [next + '?x=1', next + '#x', next.replace('.net/', '.net.invalid/'),
      next.replace('get-music-content', 'get-yapic'), next.replace('100x100', 'orig'), next.replace('/42/', '/%2f/')]) {
      assert.equal(allowedWebCoverUrl(bad, 'yandex'), false, bad);
    }
  } finally { window.close(); }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { readWebProbe, webActionScript, webInspectScript, webLevelScript } from '../electron/web-player.js';
import { webCosmeticScript } from '../electron/web-appearance.js';
import { createWebAdapter } from '../src/music-control/adapters/web.js';
import { rememberSpotifyWebRetry, spotifyAppHandoff, spotifyWebRetryUrl, webPlayerUrl } from '../src/shared/web-site.js';
import type { WebSiteState } from '../src/shared/web-site.js';

test('Spotify retries the public item only from an explicit app handoff', () => {
  const item = 'https://open.spotify.com/playlist/37i9dQZF1DZ06evO21tBya';
  const query = '?fallback=getapp&app_open_trigger=user_action&si=discard#track';
  assert.equal(spotifyAppHandoff(item + query), true);
  assert.equal(spotifyWebRetryUrl(item + query), item);
  assert.equal(webPlayerUrl('spotify', item + query), undefined, 'the handoff remains ineligible for playback scripts');
  for (const other of [item, item + '?fallback=getapp', 'https://accounts.spotify.com/login' + query,
    'https://open.spotify.com/collection/tracks' + query, 'https://open.spotify.com.bad.example/track/1' + query]) {
    assert.equal(spotifyWebRetryUrl(other), undefined);
  }
});

test('detached Yandex audio supplies transport and time without guessing absent compact controls', () => {
  const { window } = new JSDOM('<div data-test-id="MOBILE_PLAYERBAR"></div>',
    { url: 'https://music.yandex.ru/', runScripts: 'outside-only' });
  try {
    const audio = window.document.createElement('audio');
    let paused = false;
    Object.defineProperties(audio, { duration: { value: 180 }, currentTime: { writable: true, value: 25 },
      paused: { get: () => paused }, pause: { value: () => { paused = true; } } });
    Object.defineProperty(window, '__lumaWebAudio', { value: () => audio });
    Object.defineProperty(window.navigator, 'mediaSession', { value: { metadata: { title: 'Compact track', artist: 'Artist' } } });

    const evaluate = (script: string) => window.eval('const __name = (fn) => fn; ' + script);
    const current = readWebProbe(evaluate(webInspectScript('yandex')));
    assert.equal(current?.title, 'Compact track');
    assert.equal(current?.position, 25);
    assert.equal(current?.duration, 180);
    assert.equal(current?.playing, true);
    assert.equal(current?.mediaTransport, true);
    assert.equal(current?.controls.repeat, undefined);
    assert.equal(current?.controls.shuffle, undefined);

    assert.equal(evaluate(webLevelScript('yandex', 'mute')), true);
    assert.equal(audio.muted, true);
    assert.equal(evaluate(webLevelScript('yandex', 'mute')), true);
    assert.equal(audio.muted, false);
    assert.equal(evaluate(webActionScript('yandex', 'pause')), true);
    assert.equal(readWebProbe(evaluate(webInspectScript('yandex')))?.playing, false);
  } finally { window.close(); }
});

test('a guest observed playing before a title is available is not reported as the local track', () => {
  const state: WebSiteState = {
    host: 'music.yandex.ru', phase: 'ready', back: false, signIn: false, playbackPlaying: true, playbackCanPause: true,
  };
  const adapter = createWebAdapter('yandex', { site: 'yandex', state: () => state, command: async () => true, controllable: () => true }, ['pause']);
  assert.deepEqual(adapter.snapshot(), { playing: true, capabilities: ['pause'] });
  state.playbackCanPause = false;
  assert.deepEqual(adapter.snapshot(), { playing: true, capabilities: [] });
  state.signIn = true;
  assert.equal(adapter.snapshot(), undefined);
});

test('Spotify shows only one retry for the same public item and keeps its attempt history bounded', () => {
  const track = 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT';
  const query = '?fallback=getapp&app_open_trigger=user_action';
  const tried = new Set<string>();
  const target = spotifyWebRetryUrl(track + query, tried);
  assert.equal(target, track);
  rememberSpotifyWebRetry(tried, target);
  assert.equal(spotifyWebRetryUrl(track + query + '&si=discard', tried), undefined);
  const playlist = 'https://open.spotify.com/playlist/37i9dQZF1DZ06evO21tBya';
  assert.equal(spotifyWebRetryUrl(playlist + query, tried), playlist);
  for (let index = 0; index < 40; index++) {
    rememberSpotifyWebRetry(tried, 'https://open.spotify.com/track/' + String(index).padStart(22, '0'));
  }
  assert.equal(tried.size, 16);
});

test('Spotify muted catalogue video cannot claim playback during a web retry', () => {
  const { window } = new JSDOM('<video autoplay loop></video>', { url: 'https://open.spotify.com/', runScripts: 'outside-only' });
  try {
    const preview = window.document.querySelector('video')!;
    Object.defineProperty(preview, 'paused', { value: false });
    const read = () => readWebProbe(window.eval('const __name = (fn) => fn; ' + webInspectScript('spotify')));
    preview.muted = true;
    assert.equal(read()?.playing, false);
    preview.muted = false;
    preview.volume = 0;
    assert.equal(read()?.playing, false);
    preview.volume = 1;
    assert.equal(read()?.playing, true);
  } finally { window.close(); }
});

test('Yandex official modal, close button and backdrop are kept together', () => {
  const { window } = new JSDOM('<div class="Backdrop" id="overlay"></div><section role="dialog" class="PaywallDialog" id="offer"><button class="PlusOffer-close" id="dismiss">Close</button></section>',
    { url: 'https://music.yandex.ru/', runScripts: 'outside-only' });
  try {
    assert.equal(window.eval(webCosmeticScript('yandex')), true);
    for (const id of ['overlay', 'offer', 'dismiss']) {
      assert.notEqual(window.getComputedStyle(window.document.getElementById(id)!).display, 'none');
    }
  } finally { window.close(); }
});

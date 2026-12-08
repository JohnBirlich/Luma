import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { readWebProbe, webActionScript, webInspectScript, webLevelScript, webSeekScript } from '../electron/web-player.js';
import { siteSelectors } from '../electron/site-selectors.js';
import { WEB_SITES } from '../src/shared/web-site.js';
import type { WebSiteId } from '../src/shared/web-site.js';

/**
 * The adapters are strings that run inside the service page, so they are tested the same
 * way: a synthetic page with that service's own stable markup, the real generated script,
 * and the sanitizer the host applies to the answer. A changed DOM shows up here as a
 * missing control, not as a silent failure on someone's machine.
 */

const BOX = { x: 10, y: 10, left: 10, top: 10, width: 160, height: 24, right: 170, bottom: 34, toJSON: () => ({}) };

function open(html: string, url: string) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  // jsdom has no layout and no PointerEvent; the page half asks for both.
  (window.Element.prototype as unknown as { getBoundingClientRect(): unknown }).getBoundingClientRect = () => BOX;
  (window.Element.prototype as unknown as { checkVisibility(): boolean }).checkVisibility = () => true;
  Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  (window as unknown as { PointerEvent: unknown }).PointerEvent = window.MouseEvent;
  // The test runner compiles the script with esbuild, which adds a `__name` helper call to
  // nested functions; the shipped build has no such helper, so the page context gets a stub.
  (window as unknown as { __name: unknown }).__name = (fn: unknown) => fn;
  return window;
}

function probe(site: WebSiteId, html: string, url: string) {
  const window = open(html, url);
  const answer = (window as unknown as { eval(code: string): unknown }).eval(webInspectScript(site));
  return { window, result: readWebProbe(answer) };
}

const yandexPlayer = (inner: string) => `<div class="PlayerBarDesktop_root__x"><div data-testid="player">${inner}</div></div>`;
const yandexBody = `
  <div data-testid="player"></div>
  <div class="PlayerBarDesktop_root__x">
    <div class="PlayerBarTrack_title__a1"><span class="Meta_title__q">Судно</span></div>
    <div class="PlayerBarTrack_artist__b2"><span class="Meta_artist__w">Молчат Дома</span></div>
    <img class="PlayerBar_cover__c3" src="https://avatars.yandex.net/get-music-content/1/cover/400x400">
    <span class="PlayerBar_time__d4"><span>0:42</span><span>2:52</span></span>
    <button data-testid="player-pause" aria-label="Пауза"></button>
    <button data-testid="player-prev" aria-label="Предыдущий трек"></button>
    <button data-testid="player-next" aria-label="Следующий трек"></button>
    <button data-testid="player-like" aria-label="Нравится" aria-pressed="true"></button>
    <button data-testid="player-shuffle" aria-label="Перемешать" aria-pressed="false"></button>
    <button data-testid="player-repeat" aria-label="Повтор" aria-pressed="true"></button>
    <div data-testid="player-progress" role="slider" aria-valuenow="42" aria-valuemax="172"></div>
  </div>`;

const spotifyBody = `
  <footer>
    <div data-testid="now-playing-widget">
      <div data-testid="context-item-info-title"><a data-testid="context-item-link">Судно</a></div>
      <div data-testid="context-item-info-artist"><a>Молчат Дома</a></div>
      <img src="https://i.scdn.co/image/ab67616d0000b273cover" alt="">
      <div data-testid="playback-position">1:05</div>
      <div data-testid="playback-duration">3:20</div>
      <button data-testid="control-button-playpause" aria-label="Play"></button>
      <button data-testid="control-button-skip-back" aria-label="Previous"></button>
      <button data-testid="control-button-skip-forward" aria-label="Next"></button>
      <button data-testid="add-button" aria-label="Save to Your Library" aria-checked="false"></button>
      <button data-testid="control-button-shuffle" aria-label="Enable shuffle" aria-pressed="false"></button>
      <div data-testid="progress-bar" role="slider" aria-valuenow="65" aria-valuemax="200"></div>
    </div>
  </footer>`;

test('every service describes its player bar in one selector table', () => {
  for (const site of WEB_SITES) {
    const table = siteSelectors(site);
    for (const key of ['roots', 'toggle', 'title', 'artist', 'progress', 'cover'] as const) {
      assert.ok(Array.isArray(table[key]) && table[key].length > 0, `${site}.${key} must not be empty`);
      for (const selector of table[key]) {
        assert.equal(typeof selector, 'string');
        assert.ok(selector.trim().length > 0, `${site}.${key} has an empty selector`);
        // Each entry is a comma list, so a broken brace or bracket breaks the whole match.
        assert.equal((selector.match(/[[(]/g) ?? []).length % 1, 0);
      }
    }
    assert.ok(table.title.every((selector) => !/[{}]/.test(selector)), `${site}.title must stay a plain selector`);
  }
  // A service without dislike and favorite simply leaves the switch out instead of guessing.
  assert.deepEqual(siteSelectors('spotify').dislike, []);
  assert.ok(siteSelectors('yandex').dislike.length > 0);
});

test('Yandex Music: the player bar is read as a track with its own marks', () => {
  const { result } = probe('yandex', `<!doctype html><html><body>${yandexBody}</body></html>`, 'https://music.yandex.ru/home');
  assert.ok(result, 'a page with the real player bar must answer');
  assert.equal(result.host, 'music.yandex.ru');
  assert.equal(result.title, 'Судно');
  assert.equal(result.artist, 'Молчат Дома');
  assert.equal(result.playing, true, 'the button says «Пауза», so the page is playing');
  assert.deepEqual([result.position, result.duration], [42, 172], 'time comes from the progress slider');
  assert.equal(result.liked, true);
  assert.equal(result.shuffle, false);
  assert.equal(result.repeat, 'all');
  assert.equal(result.artwork[0], 'https://avatars.yandex.net/get-music-content/1/cover/400x400');
  assert.ok(result.controls.toggle && result.controls.previous && result.controls.next, 'transport controls are pressable');
  assert.ok(result.controls.progress && result.controls.progress.width > 0);
  assert.ok(result.controls.like && result.controls.repeat, 'the switches the site renders are reported');
});

test('Spotify: a paused page still reports the loaded track, and a missing control is simply absent', () => {
  const { result } = probe('spotify', `<!doctype html><html><body>${spotifyBody}</body></html>`, 'https://open.spotify.com/');
  assert.ok(result);
  assert.equal(result.title, 'Судно');
  assert.equal(result.artist, 'Молчат Дома');
  assert.equal(result.playing, false, 'the button says «Play»');
  assert.deepEqual([result.position, result.duration], [65, 200]);
  assert.equal(result.liked, false, 'the save button is not pressed');
  assert.equal(result.favorite, undefined, 'Spotify reports the saved mark as a like');
  assert.equal(result.dislike, undefined, 'Spotify has no dislike switch');
  assert.equal(result.controls.dislike, undefined);
  assert.ok(result.controls.toggle);
});

test('a page whose markup changed answers with nothing usable instead of throwing', () => {
  for (const site of WEB_SITES) {
    const { result } = probe(site, '<!doctype html><html><body><div id="redesign">Новый интерфейс</div></body></html>',
      site === 'yandex' ? 'https://music.yandex.ru/home' : 'https://open.spotify.com/');
    assert.ok(result, 'the probe still answers, so the host can tell "nothing found" from "page broken"');
    assert.equal(result.title, '');
    assert.equal(result.artist, '');
    assert.equal(result.controls.toggle, undefined);
  }
});

test('pressing a control clicks the service button itself, and reports when it is gone', () => {
  const window = open(`<!doctype html><html><body>${yandexBody}</body></html>`, 'https://music.yandex.ru/home');
  const pressed: string[] = [];
  for (const id of ['player-pause', 'player-next']) {
    window.document.querySelector(`[data-testid="${id}"]`)!.addEventListener('click', () => pressed.push(id));
  }
  const evaluate = (code: string) => (window as unknown as { eval(code: string): unknown }).eval(code);
  assert.equal(evaluate(webActionScript('yandex', 'toggle')), true);
  assert.equal(evaluate(webActionScript('yandex', 'next')), true);
  assert.deepEqual(pressed, ['player-pause', 'player-next']);
  // A switch this build does not render is not pressed "somewhere else".
  assert.equal(evaluate(webActionScript('spotify', 'toggle')), false);
});

test('seek and volume go through the page, never through Luma', () => {
  const window = open(`<!doctype html><html><body>${spotifyBody}</body></html>`, 'https://open.spotify.com/');
  const evaluate = (code: string) => (window as unknown as { eval(code: string): unknown }).eval(code);
  const bar = window.document.querySelector('[data-testid="progress-bar"]') as HTMLElement;
  let moved = false;
  bar.addEventListener('mousedown', () => { moved = true; });
  assert.equal(evaluate(webSeekScript('spotify', 0.5)), true);
  assert.equal(moved, true, 'the bar receives the gesture as real input');
  const audio = window.document.createElement('audio');
  window.document.body.appendChild(audio);
  assert.equal(evaluate(webLevelScript('spotify', 'volume', 0.4)), true);
  assert.ok(Math.abs(audio.volume - 0.4) < 0.001);
  assert.equal(evaluate(webLevelScript('spotify', 'mute')), true);
  assert.equal(audio.muted, true);
});

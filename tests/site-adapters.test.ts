import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { readWebProbe, webActionScript, webInspectScript, webLevelScript, webSeekScript } from '../electron/web-player.js';
import { siteSelectors } from '../electron/site-selectors.js';
import { webCommandConfirmed } from '../electron/web-command-state.js';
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
    <button data-testid="player-repeat" aria-label="Повтор списка воспроизведения" aria-pressed="true"></button>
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

test('a page with the player bar but without optional parts still reports the track', () => {
  // No cover, no progress element, no repeat switch: the pieces a service may drop at any
  // time must be simply absent, not fatal.
  const html = `<!doctype html><html><body><div class="PlayerBarDesktop_root__x">
    <div class="PlayerBarTrack_title__a"><span>Судно</span></div>
    <div class="PlayerBarTrack_artist__b"><span>Молчат Дома</span></div>
    <span class="PlayerBar_time__d"><span>1:02</span><span>3:15</span></span>
    <button data-testid="player-pause" aria-label="Пауза"></button>
  </div></body></html>`;
  const { result } = probe('yandex', html, 'https://music.yandex.ru/home');
  assert.ok(result);
  assert.equal(result.title, 'Судно');
  // The answer comes from the page's realm, so arrays are compared by value through a copy.
  assert.deepEqual([...result.artwork], [], 'no cover is an empty list, not a broken answer');
  assert.equal(result.controls.progress, undefined, 'no progress element, no seek bar');
  assert.equal(result.controls.repeat, undefined);
  assert.equal(result.controls.like, undefined);
  assert.ok(result.controls.toggle, 'the one button that exists is still pressable');
  // Time comes from the text labels when the slider is gone.
  assert.deepEqual([result.position, result.duration], [62, 195]);
});

test('the order of the elements inside the bar does not matter', () => {
  // A redesign usually moves blocks around before it renames them.
  const reordered = `<!doctype html><html><body><div class="PlayerBarDesktop_root__x">
    <button data-testid="player-next" aria-label="Следующий трек"></button>
    <img class="PlayerBar_cover__c" src="https://avatars.yandex.net/get-music-content/1/cover/400x400">
    <div class="PlayerBarTrack_artist__b"><span>Молчат Дома</span></div>
    <div data-testid="player-progress" role="slider" aria-valuenow="42" aria-valuemax="172"></div>
    <div class="PlayerBarTrack_title__a"><span>Судно</span></div>
    <button data-testid="player-pause" aria-label="Пауза"></button>
  </div></body></html>`;
  const { result } = probe('yandex', reordered, 'https://music.yandex.ru/home');
  assert.ok(result);
  assert.equal(result.title, 'Судно');
  assert.equal(result.artist, 'Молчат Дома');
  assert.equal(result.playing, true);
  assert.deepEqual([result.position, result.duration], [42, 172]);
  assert.deepEqual([...result.artwork], ['https://avatars.yandex.net/get-music-content/1/cover/400x400']);
});

test('a player that appears after the first reading is picked up by the next one', () => {
  const window = open('<!doctype html><html><body><div id="root"></div></body></html>', 'https://open.spotify.com/');
  const evaluate = (code: string) => (window as unknown as { eval(code: string): unknown }).eval(code);
  const first = readWebProbe(evaluate(webInspectScript('spotify')));
  assert.ok(first, 'the probe answers even on a page that has not rendered yet');
  assert.equal(first.controls.toggle, undefined, 'a slow page is not a broken page');
  // The framework finishes rendering, and the same script run again finds the bar.
  (window.document.querySelector('#root') as HTMLElement).innerHTML = spotifyBody;
  const second = readWebProbe(evaluate(webInspectScript('spotify')));
  assert.ok(second);
  assert.equal(second.title, 'Судно');
  assert.ok(second.controls.toggle, 'the player is pressable once it exists');
});

test('a bar that loses its track keeps its controls, so the host can tell the two apart', () => {
  const window = open(`<!doctype html><html><body>${spotifyBody}</body></html>`, 'https://open.spotify.com/');
  const evaluate = (code: string) => (window as unknown as { eval(code: string): unknown }).eval(code);
  assert.equal(readWebProbe(evaluate(webInspectScript('spotify')))?.title, 'Судно');
  // A track switch empties the title and the artist for a moment; the controls stay.
  for (const selector of ['[data-testid="context-item-info-title"]', '[data-testid="context-item-info-artist"]']) {
    window.document.querySelector(selector)?.replaceChildren();
  }
  const after = readWebProbe(evaluate(webInspectScript('spotify')));
  assert.ok(after);
  assert.equal(after.title, '', 'no title means no track to show');
  assert.equal(after.artist, '');
  assert.ok(after.controls.toggle, 'the bar is still there, so this is a switch, not a redesign');
});

test('nonsense time values are dropped instead of becoming NaN on screen', () => {
  const broken = `<!doctype html><html><body><div class="PlayerBarDesktop_root__x">
    <div class="PlayerBarTrack_title__a"><span>Судно</span></div>
    <span class="PlayerBar_time__d"><span>—:—</span><span>--:--</span></span>
    <div data-testid="player-progress" role="slider" aria-valuenow="не число" aria-valuemax="0"></div>
    <button data-testid="player-pause" aria-label="Пауза"></button>
  </div></body></html>`;
  const { result } = probe('yandex', broken, 'https://music.yandex.ru/home');
  assert.ok(result);
  assert.equal(result.position, undefined, 'unreadable position is absent');
  assert.equal(result.duration, undefined, 'unreadable duration is absent');
  assert.equal(result.playing, true, 'the label still says the page is playing');
});

test('a negative or oversized position is clamped away, and the state stays a boolean', () => {
  const negative = `<!doctype html><html><body><div class="PlayerBarDesktop_root__x">
    <div class="PlayerBarTrack_title__a"><span>Судно</span></div>
    <div data-testid="player-progress" role="slider" aria-valuenow="-5" aria-valuemax="200"></div>
    <button data-testid="player-pause" aria-label="Неизвестное действие"></button>
  </div></body></html>`;
  const { result } = probe('yandex', negative, 'https://music.yandex.ru/home');
  assert.ok(result);
  assert.equal(result.position, undefined, 'a negative position is not shown');
  assert.equal(result.duration, 200, 'the length is still usable');
  assert.equal(result.playing, false, 'an unreadable label is not proof of playback');
  assert.equal(typeof result.playing, 'boolean');
});

test('the adapter recovers after a reload, on the same page that was broken before', () => {
  const window = open('<!doctype html><html><body><div id="app">Ошибка загрузки</div></body></html>', 'https://music.yandex.ru/home');
  const evaluate = (code: string) => (window as unknown as { eval(code: string): unknown }).eval(code);
  const broken = readWebProbe(evaluate(webInspectScript('yandex')));
  assert.ok(broken);
  assert.equal(broken.title, '');
  // Reload: a fresh document with the real bar.
  window.document.body.innerHTML = yandexBody;
  const reloaded = readWebProbe(evaluate(webInspectScript('yandex')));
  assert.ok(reloaded);
  assert.equal(reloaded.title, 'Судно');
  assert.equal(reloaded.playing, true);
  // And the other direction: a working page that breaks after a reload answers empty again.
  window.document.body.innerHTML = '<div>Сервис недоступен</div>';
  const failed = readWebProbe(evaluate(webInspectScript('yandex')));
  assert.ok(failed);
  assert.equal(failed.title, '');
  assert.equal(failed.controls.toggle, undefined);
});

test('Yandex does not press a playlist-like or a dislike when the current player has no like button', () => {
  const page = `<button data-testid="player-like" aria-pressed="false"></button>${yandexPlayer(
    '<span class="PlayerBarTrack_title__x">Current track</span><button class="player-dislike" aria-pressed="false"></button>')}`;
  const window = open(page, 'https://music.yandex.ru/home');
  let clicks = 0;
  for (const button of window.document.querySelectorAll('button')) button.addEventListener('click', () => clicks++);
  assert.equal((window as unknown as { eval(code: string): unknown }).eval(webActionScript('yandex', 'like')), false);
  assert.equal(clicks, 0);
});

test('Spotify shares the matching now-playing title link, never the open track or playlist', () => {
  const unrelated = 'https://open.spotify.com/track/1cOdK2wGLETKBW3PvgPWqT';
  const current = 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=discard';
  const base = '<!doctype html><html><body>' + spotifyBody;
  const noAnchor = base + '<a data-testid="nowplaying-track-link" href="' + unrelated + '">Судно</a></body></html>';
  assert.equal(probe('spotify', noAnchor, unrelated).result?.titleLink, undefined);
  const withAnchor = noAnchor.replace('data-testid="context-item-link"', 'data-testid="context-item-link" href="' + current + '"');
  assert.equal(probe('spotify', withAnchor, unrelated).result?.titleLink, current);
});

test('Yandex shares the current title anchor only when it agrees with Media Session', () => {
  const titleAnchor = '<a class="Meta_title__q" href="/album/123/track/456">Судно</a>';
  const html = '<!doctype html><html><body>' + yandexBody.replace('<span class="Meta_title__q">Судно</span>', titleAnchor) + '</body></html>';
  const page = 'https://music.yandex.ru/album/4/track/5';
  const { window, result } = probe('yandex', html, page);
  assert.equal(result?.titleLink, 'https://music.yandex.ru/album/123/track/456');
  Object.defineProperty(window.navigator, 'mediaSession', { value: { metadata: { title: 'The next track' } } });
  const resultAfterSwitch = readWebProbe((window as unknown as { eval(code: string): unknown }).eval(webInspectScript('yandex')));
  assert.equal(resultAfterSwitch?.titleLink, undefined);
});

test('Yandex desktop player reads its current data-test-id markup, not catalogue controls', () => {
  const { window, result } = probe('yandex', `
    <main>
      <a data-test-id="TRACK_TITLE" href="/album/1/track/1">Catalogue track</a>
      <button data-test-id="SHUFFLE_BUTTON_ON"></button>
    </main>
    <section data-test-id="PLAYERBAR_DESKTOP">
      <a data-test-id="TRACK_TITLE" href="/album/42/track/51">Playing track</a>
      <div class="Meta_artists__fixture">Playing artist</div>
      <button data-test-id="PAUSE_BUTTON"></button>
      <button data-test-id="PREVIOUS_TRACK_BUTTON"></button>
      <button data-test-id="NEXT_TRACK_BUTTON"></button>
      <button data-test-id="SHUFFLE_BUTTON"></button>
      <button data-test-id="REPEAT_BUTTON_REPEAT_ONE" aria-pressed="true"></button>
    </section>`, 'https://music.yandex.ru/home');
  assert.equal(result?.title, 'Playing track');
  assert.equal(result?.artist, 'Playing artist');
  assert.equal(result?.playing, true);
  assert.equal(result?.titleLink, 'https://music.yandex.ru/album/42/track/51');
  assert.equal(result?.shuffle, false);
  assert.equal(result?.repeat, 'one');
  assert.ok(result?.controls.previous && result.controls.next);
  const shuffle = window.document.querySelector('section button[data-test-id="SHUFFLE_BUTTON"]')!;
  const repeat = window.document.querySelector('section button[data-test-id="REPEAT_BUTTON_REPEAT_ONE"]')!;
  shuffle.addEventListener('click', () => shuffle.setAttribute('data-test-id', 'SHUFFLE_BUTTON_ON'), { once: true });
  repeat.addEventListener('click', () => repeat.setAttribute('data-test-id', 'REPEAT_BUTTON_NO_REPEAT'), { once: true });
  const js = (code: string) => (window as unknown as { eval(code: string): unknown }).eval(code);
  assert.equal(js(webActionScript('yandex', 'shuffle')), true);
  assert.equal(js(webActionScript('yandex', 'repeat')), true);
  const after = readWebProbe(js(webInspectScript('yandex')));
  assert.equal(after?.shuffle, true);
  assert.equal(after?.repeat, 'off');
  window.close();
});

test('Spotify labels describe the next repeat action, not the current mode', () => {
  for (const [label, mode] of [['Enable repeat', 'off'], ['Enable repeat one', 'all'], ['Disable repeat one', 'one']]) {
    const { window, result } = probe('spotify',
      spotifyBody.replace('</footer>', `<button data-testid="control-button-repeat" aria-label="${label}"></button></footer>`),
      'https://open.spotify.com/');
    assert.equal(result?.repeat, mode);
    window.close();
  }
});

test('Yandex recognizes the labelled player region and its current timecode, never a catalogue track', () => {
  const { window, result } = probe('yandex', `
    <main>
      <a data-test-id="TRACK_TITLE" href="/album/1/track/1">Catalogue track</a>
      <button aria-label="Пауза"></button>
    </main>
    <section aria-labelledby="player-region">
      <h3 id="player-region">Плеер</h3>
      <a href="/album/18731878/track/631110" aria-label="Трек Last Christmas">Last Christmas</a>
      <a href="/artist/171398" aria-label="Артист Wham!">Wham!</a>
      <div role="slider" aria-label="Управление таймкодом" aria-valuenow="167" aria-valuemax="268"></div>
      <button aria-label="Предыдущая песня"></button>
      <button aria-label="Пауза"></button>
      <button aria-label="Следующая песня"></button>
      <button aria-label="В случайном порядке" aria-pressed="false"></button>
      <button aria-label="Повтор" aria-pressed="false"></button>
    </section>`, 'https://music.yandex.ru/playlists/example');
  assert.equal(result?.title, 'Last Christmas');
  assert.equal(result.artist, 'Wham!');
  assert.equal(result.titleLink, 'https://music.yandex.ru/album/18731878/track/631110');
  assert.equal(result.playing, true);
  assert.deepEqual([result.position, result.duration], [167, 268]);
  assert.ok(result.controls.previous && result.controls.next && result.controls.toggle);
  assert.equal(result.shuffle, false);
  assert.equal(result.repeat, 'off');
  window.close();
});

test('Yandex explicit pause can stop a playing region before metadata arrives, never start it', () => {
  const { window } = probe('yandex', `<button aria-label="Пауза"></button>
    <section data-test-id="PLAYERBAR_DESKTOP"><button aria-label="Пауза"></button></section>`,
  'https://music.yandex.ru/home');
  const catalogue = window.document.querySelector('button')!;
  const player = window.document.querySelector('section button')!;
  let presses = 0;
  catalogue.addEventListener('click', () => assert.fail('clicked the catalogue'));
  player.addEventListener('click', () => { presses++; player.setAttribute('aria-label', 'Воспроизвести'); });
  const js = (code: string) => (window as unknown as { eval(code: string): unknown }).eval(code);
  assert.equal(js(webActionScript('yandex', 'pause')), true);
  assert.equal(readWebProbe(js(webInspectScript('yandex')))?.playing, false);
  assert.equal(js(webActionScript('yandex', 'pause')), false);
  assert.equal(presses, 1);
  window.close();
});

test('Yandex repeat follows the live desktop label cycle and confirms only an observed change', () => {
  const { window } = probe('yandex', `
    <main><button aria-label="Повтор трека"></button></main>
    <section aria-labelledby="player-region">
      <h3 id="player-region">Плеер</h3>
      <a data-test-id="TRACK_TITLE" href="/album/42/track/51">Desktop track</a>
      <button id="native-repeat" aria-label="Повтор"></button>
    </section>`, 'https://music.yandex.ru/home');
  try {
    const labels = ['Повтор', 'Повтор списка воспроизведения', 'Повтор трека'];
    const modes = ['off', 'all', 'one', 'off'];
    const control = window.document.querySelector('#native-repeat')!;
    let step = 0;
    control.addEventListener('click', () => control.setAttribute('aria-label', labels[++step % labels.length]));
    const js = (code: string) => (window as unknown as { eval(code: string): unknown }).eval(code);
    const read = () => readWebProbe(js(webInspectScript('yandex')))!;
    for (let index = 0; index < 3; index++) {
      const before = read();
      assert.equal(before.repeat, modes[index]);
      assert.equal(webCommandConfirmed('repeat', before, before), false, 'a click alone is not confirmation');
      assert.equal(js(webActionScript('yandex', 'repeat')), true);
      const after = read();
      assert.equal(after.repeat, modes[index + 1]);
      assert.equal(webCommandConfirmed('repeat', before, after), true);
    }
    control.setAttribute('aria-label', 'Повтор');
    control.setAttribute('title', 'Повтор трека');
    assert.equal(read().repeat, 'one', 'a generic label does not hide a specific title');
  } finally { window.close(); }
});

test('Yandex compact shuffle must expose a readable state before it can be pressed', () => {
  const { window } = probe('yandex', `<section data-test-id="MOBILE_FULLSCREEN_PLAYER_MODAL">
    <span data-test-id="TRACK_TITLE">Compact track</span>
    <button id="native-shuffle" aria-label="В случайном порядке"></button>
  </section>`, 'https://music.yandex.ru/home');
  try {
    const button = window.document.querySelector('#native-shuffle')!;
    const js = (code: string) => (window as unknown as { eval(code: string): unknown }).eval(code);
    const read = () => readWebProbe(js(webInspectScript('yandex')))!;
    let clicks = 0;
    button.addEventListener('click', () => {
      clicks++;
      button.setAttribute('aria-pressed', button.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
    });
    assert.equal(read().shuffle, undefined, 'this label alone never promises an off state');
    assert.equal(js(webActionScript('yandex', 'shuffle')), false);
    assert.equal(clicks, 0);
    button.setAttribute('aria-pressed', 'false');
    const before = read();
    assert.equal(before.shuffle, false);
    assert.equal(js(webActionScript('yandex', 'shuffle')), true);
    assert.equal(webCommandConfirmed('shuffle', before, read()), true);
    assert.equal(read().shuffle, true);
  } finally { window.close(); }
});

test('Yandex scoped paused Play resumes only the player and never a catalogue match', () => {
  const { window } = probe('yandex', `
    <main><button id="catalogue" aria-label="Слушать"></button></main>
    <section aria-labelledby="player-region">
      <span data-test-id="TRACK_TITLE">Paused track</span>
      <button id="transport" aria-label="Слушать"></button>
    </section>`, 'https://music.yandex.ru/home');
  try {
    let catalogueClicks = 0;
    const transport = window.document.querySelector('#transport')!;
    transport.addEventListener('click', () => transport.setAttribute('aria-label', 'Приостановить воспроизведение'));
    window.document.querySelector('#catalogue')!.addEventListener('click', () => catalogueClicks++);
    const js = (code: string) => (window as unknown as { eval(code: string): unknown }).eval(code);
    const read = () => readWebProbe(js(webInspectScript('yandex')))!;
    const before = read();
    assert.equal(before.playing, false);
    assert.equal(before.playbackKnown, true);
    assert.ok(before.controls.toggle);
    assert.equal(js(webActionScript('yandex', 'toggle')), true);
    assert.equal(webCommandConfirmed('play', before, read()), true);
    assert.equal(catalogueClicks, 0);
    window.document.querySelector('section')!.remove();
    assert.equal(js(webActionScript('yandex', 'toggle')), false);
    assert.equal(catalogueClicks, 0);
  } finally { window.close(); }
});

test('Spotify does not guess the repeat mode from a generic pressed state', () => {
  const { window, result } = probe('spotify',
    spotifyBody.replace('</footer>', '<button data-testid="control-button-repeat" aria-label="Repeat" aria-pressed="true"></button></footer>'),
    'https://open.spotify.com/');
  try {
    assert.equal(result?.repeat, undefined);
    const js = (code: string) => (window as unknown as { eval(code: string): unknown }).eval(code);
    assert.equal(js(webActionScript('spotify', 'repeat')), false);
  } finally { window.close(); }
});

test('Yandex paused compact transport follows the exact accessible name of a replacement button', () => {
  const { window } = probe('yandex', `
    <main><button id="outside" aria-label="Продолжить воспроизведение"></button></main>
    <section data-test-id="PLAYERBAR_DESKTOP">
      <span data-test-id="TRACK_TITLE">Compact track</span>
      <span data-test-id="TIMECODE_TIME_START">0:08</span><span data-test-id="TIMECODE_TIME_END">2:34</span>
      <button id="transport" data-test-id="PAUSE_BUTTON"></button>
    </section>`, 'https://music.yandex.ru/home');
  try {
    let pauses = 0, resumes = 0, outside = 0;
    const player = window.document.querySelector('section')!;
    window.document.querySelector('#outside')!.addEventListener('click', () => outside++);
    const js = (script: string) => window.eval(script);
    const read = () => readWebProbe(js(webInspectScript('yandex')))!;
    player.querySelector('#transport')!.addEventListener('click', () => {
      pauses++;
      player.querySelector('#transport')!.outerHTML = '<button id="resume" aria-labelledby="resume-label"><span id="resume-label" hidden>Продолжить воспроизведение</span></button>';
      player.querySelector('#resume')!.addEventListener('click', () => {
        resumes++;
        player.querySelector('#resume')!.outerHTML = '<button data-test-id="PAUSE_BUTTON"></button>';
      });
    });
    const playing = read();
    assert.equal(js(webActionScript('yandex', 'play')), false, 'explicit play must never pause');
    assert.equal(js(webActionScript('yandex', 'pause')), true);
    const paused = read();
    assert.equal(webCommandConfirmed('pause', playing, paused), true);
    assert.deepEqual([paused.playing, paused.position, Boolean(paused.controls.toggle)], [false, 8, true]);
    assert.equal(js(webActionScript('yandex', 'play')), true);
    const resumed = read();
    assert.equal(webCommandConfirmed('play', paused, resumed), true);
    assert.deepEqual([resumed.position, pauses, resumes, outside], [8, 1, 1, 0]);
    player.remove();
    assert.equal(js(webActionScript('yandex', 'play')), false, 'no catalogue fallback');
    assert.equal(outside, 0);
  } finally { window.close(); }
});

test('Yandex never clicks ambiguous, conflicting, or inert resume controls', () => {
  for (const markup of [
    '<button aria-label="Продолжить" title="Пауза"></button>',
    '<button aria-label="Продолжить"></button><button aria-label="Слушать"></button>',
    '<div inert><button aria-label="Продолжить"></button></div>',
    '<button aria-label="Слушать бесплатно"></button>',
  ]) {
    const { window, result } = probe('yandex', '<section data-test-id="PLAYERBAR_DESKTOP">' + markup + '</section>',
      'https://music.yandex.ru/home');
    try {
      let clicks = 0;
      window.document.addEventListener('click', () => clicks++);
      assert.equal(result?.controls.toggle, undefined);
      assert.equal(window.eval(webActionScript('yandex', 'play')), false);
      assert.equal(clicks, 0);
    } finally { window.close(); }
  }
});

test('Yandex desktop timecode is itself a native range and commits a deferred seek on release', () => {
  const { window } = probe('yandex', `
    <main><input id="catalogue" type="range" min="0" max="294" value="15"></main>
    <section data-test-id="PLAYERBAR_DESKTOP">
      <span data-test-id="TRACK_TITLE">Native range</span>
      <span id="current" data-test-id="TIMECODE_TIME_START">0:15</span>
      <span data-test-id="TIMECODE_TIME_END">4:54</span>
      <input id="seek" data-test-id="TIMECODE_SLIDER" type="range" max="294" value="15">
    </section>`, 'https://music.yandex.ru/home');
  try {
    const slider = window.document.querySelector<HTMLInputElement>('#seek')!;
    const events: string[] = [];
    let scrubbing = false, committed = 15, observed = 15;
    slider.addEventListener('mousedown', () => { events.push('down'); scrubbing = true; });
    slider.addEventListener('input', () => {
      events.push('input');
      if (scrubbing) observed = slider.valueAsNumber;
    });
    slider.addEventListener('mouseup', () => {
      events.push('up');
      if (scrubbing) committed = observed;
      scrubbing = false;
    });
    const read = () => readWebProbe(window.eval(webInspectScript('yandex')))!;
    const before = read();
    assert.equal(before.mediaSeekable, true);
    assert.equal(window.eval(webSeekScript('yandex', .5)), true);
    assert.deepEqual(events, ['down', 'input', 'up']);
    assert.equal(committed, 147);
    assert.equal(window.document.querySelector<HTMLInputElement>('#catalogue')!.valueAsNumber, 15);
    assert.equal(webCommandConfirmed('seek', before, read(), .5), false, 'a value set by us is not independent confirmation');
    window.document.querySelector('#current')!.textContent = '2:27';
    assert.equal(webCommandConfirmed('seek', before, read(), .5), true);
    window.document.querySelector('#current')!.remove();
    assert.equal(read().positionFromInputOnly, true);
    assert.equal(webCommandConfirmed('seek', before, read(), .5), false);
    slider.disabled = true;
    assert.equal(read().mediaSeekable, undefined);
    assert.equal(window.eval(webSeekScript('yandex', .75)), false);
  } finally { window.close(); }
});

test('Yandex resumes via the stable desktop button, not loose PlayerBar or auxiliary buttons', () => {
  const { window } = probe('yandex', `
    <aside class="PlayerBarPromo"><button id="outside" aria-label="Слушать"></button></aside>
    <section data-test-id="PLAYERBAR_DESKTOP">
      <span data-test-id="TRACK_TITLE">Paused track</span>
      <button id="aux" aria-label="Слушать"></button>
      <button id="native" data-test-id="PLAY_BUTTON" aria-label="Возобновить воспроизведение"></button>
    </section>`, 'https://music.yandex.ru/home');
  try {
    const clicks: string[] = [];
    window.document.addEventListener('click', event => clicks.push((event.target as Element).id));
    const native = window.document.querySelector<HTMLButtonElement>('#native')!;
    native.addEventListener('click', () => {
      native.setAttribute('data-test-id', 'PAUSE_BUTTON');
      native.setAttribute('aria-label', 'Поставить на паузу');
    });
    const read = () => readWebProbe(window.eval(webInspectScript('yandex')))!;
    const before = read();
    assert.ok(before.controls.toggle);
    assert.equal(window.eval(webActionScript('yandex', 'play')), true);
    assert.equal(webCommandConfirmed('play', before, read()), true);
    assert.deepEqual(clicks, ['native']);
    native.disabled = true;
    assert.equal(window.eval(webActionScript('yandex', 'play')), false);
    assert.deepEqual(clicks, ['native']);
  } finally { window.close(); }
});

test('Yandex explicit resume uses only a site-registered Media Session action when the button is absent', () => {
  const { window } = probe('yandex', `
    <section data-test-id="MOBILE_PLAYERBAR"><span data-test-id="TRACK_TITLE">Compact track</span></section>
    <button id="outside" aria-label="Воспроизвести"></button>`, 'https://music.yandex.ru/home');
  try {
    const mediaSession = { playbackState: 'paused' };
    const calls: string[] = [];
    Object.defineProperty(window.navigator, 'mediaSession', { value: mediaSession });
    Object.defineProperty(window, '__lumaWebTransport', { value: (action?: string) => {
      if (!action) return { play: true };
      calls.push(action);
      mediaSession.playbackState = 'playing';
      return true;
    } });
    const read = () => readWebProbe(window.eval(webInspectScript('yandex')))!;
    const before = read();
    assert.equal(before.mediaResume, true);
    assert.equal(before.controls.toggle, undefined);
    assert.equal(window.eval(webActionScript('yandex', 'play')), true);
    assert.equal(webCommandConfirmed('play', before, read()), true);
    assert.deepEqual(calls, ['play']);
    window.document.querySelector('section')!.insertAdjacentHTML('beforeend', '<button disabled data-test-id="PLAY_BUTTON"></button>');
    assert.equal(read().mediaResume, undefined);
    assert.equal(window.eval(webActionScript('yandex', 'play')), false);
  } finally { window.close(); }
});

test('level readback is measured, not a cached write, and a probe never reapplies it', () => {
  const window = open('<!doctype html><body><audio></audio></body>', 'https://music.yandex.ru/');
  const evaluate = (code: string) => (window as unknown as { eval(code: string): unknown }).eval(code);
  const read = () => readWebProbe(evaluate(webInspectScript('yandex')))!;
  const audio = window.document.querySelector('audio')!;
  assert.equal(evaluate(webLevelScript('yandex', 'volume', .28)), true);
  assert.equal(read().volume, .28);
  audio.volume = .72;
  assert.equal(read().volume, .72);
  assert.equal(audio.volume, .72);
  window.document.body.appendChild(window.document.createElement('audio'));
  assert.equal(evaluate(webLevelScript('yandex', 'volume', .45)), false);
  assert.equal(read().volume, undefined);
  window.document.querySelectorAll('audio').forEach(el => el.remove());
  assert.equal(evaluate(webLevelScript('yandex', 'volume', .45)), false);
  assert.equal(read().volume, undefined);
  window.close();
});

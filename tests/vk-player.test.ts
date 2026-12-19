import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { inspectVkPlayer } from '../electron/vk-player.js';
import type { VkPlaybackAction, VkNowPlaying } from '../src/shared/vk-site.js';

const currentLink = 'https://vk.ru/audio-44_23';
const otherLink = 'https://vk.ru/audio-44_24';
const controls = `<button id="native-play" aria-label="Слушать"></button>
  <button aria-label="Предыдущая аудиозапись"></button><button aria-label="Следующая аудиозапись"></button>`;
const player = (extra: string, link = currentLink) => `<section class="audio_page_player2">
    <a class="audio_page_player2_title" href="${link}">Same track</a>
    <a class="audio_page_player2_performer">A singer</a>${controls}${extra}</section>`;
function fixture(html: string) {
  const dom = new JSDOM(html, { url: currentLink, runScripts: 'outside-only' });
  const doc = dom.window.document;
  const counts: string[] = [];
  let hit: Element | undefined;
  Object.defineProperties(dom.window.Element.prototype, {
    getBoundingClientRect: { value: () => ({ left: 40, top: 20, width: 140, height: 40 }) },
    checkVisibility: { value: function (this: Element, options: { opacityProperty?: boolean }) {
      return !(options.opacityProperty && this.closest('[data-test-translucent]'));
    } },
    scrollIntoView: { value: () => undefined },
  });
  Object.defineProperty(dom.window.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  Object.defineProperty(doc, 'elementFromPoint', { value: () => hit ?? null });
  doc.addEventListener('click', event => { if (event.target instanceof dom.window.HTMLElement) counts.push(event.target.id); });
  const probe = (action: VkPlaybackAction | null = null, gesture: 'click' | 'trusted' = 'click', expected?: string) =>
    dom.window.eval('const __name = (fn) => fn; ' + inspectVkPlayer(action, undefined, gesture, expected));
  return { doc, counts, read: (): VkNowPlaying => probe(), hit: (selector: string) => { hit = doc.querySelector(selector) ?? undefined; }, probe };
}

test('VK prefers the visible mode switches over hidden compact duplicates', () => {
  const hidden = `<div id="page_header" style="opacity:0" data-test-translucent><section id="top_audio_player">${controls}
    <button id="hidden-shuffle" class="top_audio_player_shuffle" aria-pressed="true"></button>
    <button class="top_audio_player_repeat" data-repeat="one"></button></section></div>`;
  const f = fixture(hidden + player(`<button id="real-shuffle" aria-label="Слушать вперемешку"><svg class="vkuiIcon--shuffle_24"></svg></button>
    <button id="real-repeat" aria-label="Повторять"><svg class="vkuiIcon--repeat_24"></svg></button>`));
  assert.equal(f.read().shuffle, false);
  assert.equal(f.read().repeat, 'off');
  f.hit('#real-shuffle svg');
  assert.deepEqual(JSON.parse(JSON.stringify(f.probe('shuffle', 'trusted'))), { point: { x: 110, y: 40 } });
  f.hit('#native-play');
  assert.equal(f.probe('shuffle', 'trusted'), false, 'a coordinate pointing at another control is not sent');
  f.probe('shuffle');
  f.probe('repeat');
  assert.deepEqual(f.counts, ['real-shuffle', 'real-repeat']);
});

test('VK reads labelled and explicit queue modes without guessing from a generic icon', () => {
  const f = fixture(player(`<button id="shuffle" aria-label="Слушать по порядку"><svg class="vkuiIcon--shuffle_24"></svg></button>
    <button id="repeat" aria-label="Не повторять"><svg class="vkuiIcon--repeat_24"></svg></button>`));
  assert.equal(f.read().shuffle, true);
  assert.equal(f.read().repeat, 'all');
  f.doc.querySelector('#repeat svg')?.setAttribute('class', 'vkuiIcon--repeat_one_24');
  assert.equal(f.read().repeat, 'one');
  f.doc.querySelector('#shuffle')?.setAttribute('aria-label', 'Перемешивание');
  assert.equal(f.read().shuffle, undefined);
});

test('VK history never resumes a different song and may address a unique exact row', () => {
  const row = `<div class="audio_row"><a href="${currentLink}">Same track</a><button id="exact-row" aria-label="Начать прослушивание"></button></div>`;
  const wrong = fixture(player('', otherLink));
  assert.equal(wrong.probe('toggle', 'click', currentLink), false);
  assert.deepEqual(wrong.counts, []);
  const exact = fixture(player('', currentLink));
  assert.equal(exact.probe('toggle', 'click', currentLink), true);
  assert.deepEqual(exact.counts, ['native-play']);
  const targeted = fixture(player('', otherLink) + row);
  assert.equal(targeted.probe('toggle', 'click', currentLink), true);
  assert.deepEqual(targeted.counts, ['exact-row']);
  const ambiguous = fixture(player('', otherLink) + row + row);
  assert.equal(ambiguous.probe('toggle', 'click', currentLink), false);
});

test('VK does not click a catalogue repeat button or an unreadable player repeat mode', () => {
  const outside = '<main><button id="outside" aria-label="Повторять"></button></main>';
  const unrelated = fixture(outside + player(''));
  assert.equal(unrelated.read().repeat, undefined);
  assert.equal(unrelated.probe('repeat'), false);
  assert.deepEqual(unrelated.counts, []);

  const unknown = fixture(outside + player('<button id="inside" aria-label="Повтор"><svg class="vkuiIcon--repeat_24"></svg></button>'));
  assert.equal(unknown.read().repeat, undefined);
  assert.equal(unknown.probe('repeat'), false);
  assert.deepEqual(unknown.counts, []);
  unknown.doc.querySelector('#inside')?.setAttribute('data-repeat', 'all');
  assert.equal(unknown.read().repeat, 'all');
  assert.equal(unknown.probe('repeat'), true);
  assert.deepEqual(unknown.counts, ['inside']);
});

test('VK reads current nested UI state across the shuffle and repeat cycle, not stale labels', () => {
  const f = fixture(player(`
    <button id="shuffle" aria-label="Слушать вперемешку"><span data-state="unchecked"><svg class="vkuiIcon--shuffle_24"></svg></span></button>
    <button id="repeat" aria-label="Повторять"><span data-mode="off"><svg class="vkuiIcon--repeat_24"></svg></span></button>
  `));
  const shuffle = f.doc.querySelector('#shuffle span')!;
  const repeat = f.doc.querySelector('#repeat span')!;
  f.doc.querySelector('#shuffle')!.addEventListener('click', () =>
    shuffle.setAttribute('data-state', shuffle.getAttribute('data-state') === 'checked' ? 'unchecked' : 'checked'));
  f.doc.querySelector('#repeat')!.addEventListener('click', () => repeat.setAttribute('data-mode',
    repeat.getAttribute('data-mode') === 'off' ? 'all' : repeat.getAttribute('data-mode') === 'all' ? 'one' : 'off'));
  assert.equal(f.read().shuffle, false);
  f.probe('shuffle');
  assert.equal(f.read().shuffle, true);
  f.probe('shuffle');
  assert.equal(f.read().shuffle, false);
  assert.equal(f.read().repeat, 'off');
  for (const mode of ['all', 'one', 'off']) {
    assert.equal(f.probe('repeat'), true);
    assert.equal(f.read().repeat, mode);
    assert.equal(f.read().link, currentLink);
  }
  shuffle.removeAttribute('data-state');
  f.doc.querySelector('#shuffle')!.setAttribute('aria-label', 'Перемешивание');
  assert.equal(f.read().shuffle, undefined);
  assert.equal(f.probe('shuffle'), false);
  assert.equal(f.counts.length, 5);
});

test('VK understands modern state modifier classes and a repeat-one glyph, never a generic icon', () => {
  const f = fixture(player(`
    <button data-testid="audio-player-shuffle" class="AudioPlayer__shuffle--selected__k2">
      <svg class="vkuiIcon--shuffle_24"></svg></button>
    <button data-testid="audio-player-repeat" aria-pressed="true"><svg><use href="#vkuiIcon--repeat_1_24"></use></svg></button>
  `));
  assert.equal(f.read().shuffle, true);
  assert.equal(f.read().repeat, 'one');
  f.doc.querySelector('[data-testid="audio-player-shuffle"]')!.className = 'AudioPlayer__shuffle';
  assert.equal(f.read().shuffle, undefined);
});

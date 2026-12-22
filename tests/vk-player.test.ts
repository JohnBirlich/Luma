import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { inspectVkPlayer } from '../electron/vk-player.js';
import { rankVkArtwork } from '../src/shared/vk-site.js';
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
  const probe = (action: VkPlaybackAction | null = null, gesture: 'click' | 'trusted' = 'click', expected?: string, ratio?: number) =>
    dom.window.eval('const __name = (fn) => fn; ' + inspectVkPlayer(action, ratio, gesture, expected));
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

test('VK mirrors repeat-all and shuffle from the native themed glyph when labels and outlines stay unchanged', () => {
  const palette = '<style>:root{--vkui--color_icon_accent:#2688eb;--vkui--color_icon_secondary:#818c99}</style>';
  const f = fixture(palette + player(`
    <button id="real-shuffle" aria-label="Слушать вперемешку" title="Слушать в случайном порядке">
      <svg class="vkuiIcon--shuffle_outline_24"><path style="fill:rgb(129, 140, 153)"></path></svg></button>
    <button id="real-repeat" aria-label="Повторять" title="Повторять">
      <svg class="vkuiIcon--repeat_outline_24"><path style="stroke:rgb(129, 140, 153)"></path></svg></button>`));
  const shuffle = f.doc.querySelector<SVGElement>('#real-shuffle path')!;
  const repeat = f.doc.querySelector<SVGElement>('#real-repeat path')!;
  const glyph = f.doc.querySelector('#real-repeat svg')!;
  let shuffled = false, repeating = 0;
  f.doc.querySelector('#real-shuffle')!.addEventListener('click', () => {
    shuffled = !shuffled;
    shuffle.style.fill = shuffled ? 'rgb(38, 136, 235)' : 'rgb(129, 140, 153)';
  });
  f.doc.querySelector('#real-repeat')!.addEventListener('click', () => {
    repeating = (repeating + 1) % 3;
    repeat.style.stroke = repeating ? 'rgb(38, 136, 235)' : 'rgb(129, 140, 153)';
    glyph.setAttribute('class', repeating === 2 ? 'vkuiIcon--repeat_one_24' : 'vkuiIcon--repeat_outline_24');
  });
  assert.equal(f.read().shuffle, false);
  assert.equal(f.probe('shuffle'), true);
  assert.equal(f.read().shuffle, true);
  assert.equal(f.probe('shuffle'), true);
  assert.equal(f.read().shuffle, false);
  assert.equal(f.read().repeat, 'off');
  for (const mode of ['all', 'one', 'off']) {
    assert.equal(f.probe('repeat'), true);
    assert.equal(f.read().repeat, mode);
    assert.equal(f.read().link, currentLink);
  }
  assert.deepEqual(f.counts, ['real-shuffle', 'real-shuffle', 'real-repeat', 'real-repeat', 'real-repeat']);
});

test('VK reads the scoped desktop hover and pressed icon palette including alpha colors', () => {
  // Desktop token names/variants from the published vkComDark VKUI theme.
  const palette = `<style>:root{
    --vkui--color_icon_accent:#71AAEB;
    --vkui--color_icon_accent--hover:#77ADEC;
    --vkui--color_icon_accent--active:#7CB1ED;
    --vkui--color_icon_medium_alpha:rgba(255,255,255,.48);
    --vkui--color_icon_medium_alpha--hover:rgba(255,255,255,.52);
  }</style>`;
  const f = fixture(palette + player(`
    <button id="s" aria-label="Слушать в случайном порядке">
      <svg class="vkuiIcon--shuffle_24"><path style="fill:rgba(255,255,255,.52)"></path></svg></button>
    <button id="r" aria-label="Повторять">
      <svg class="vkuiIcon--repeat_24"><path style="stroke:rgba(255,255,255,.48)"></path></svg></button>`));
  assert.equal(f.read().shuffle, false);
  assert.equal(f.read().repeat, 'off');
  f.doc.querySelector<SVGElement>('#s path')!.style.fill = 'rgb(119,173,236)';
  f.doc.querySelector<SVGElement>('#r path')!.style.stroke = 'rgb(124,177,237)';
  assert.equal(f.read().shuffle, true, 'unchanged tooltip is not an off signal over native hover paint');
  assert.equal(f.read().repeat, 'all', 'pressed paint can use a distinct theme token');
});

test('VK recognizes a runtime accent without requiring an unused secondary palette token', () => {
  const f = fixture('<style>:root{--icon_accent:#71aaeb}</style>' + player(
    '<button aria-label="Повторять"><svg class="vkuiIcon--repeat_24"><path style="fill:rgb(113,170,235)"></path></svg></button>'));
  assert.equal(f.read().repeat, 'all');
  f.doc.querySelector<SVGElement>('path')!.style.fill = 'rgb(114,170,235)';
  assert.equal(f.read().repeat, undefined, 'an unmatched color is not promoted to on or off');
});

test('VK reads scoped legacy desktop Appearance tokens without assuming a fixed blue', () => {
  const f = fixture('<style>:root{--accent:#0077ff;--dynamic_blue:#2688eb;--icon_secondary_alpha:rgba(255,255,255,.4)}</style>' +
    player('<button aria-label="Слушать в случайном порядке"><svg class="vkuiIcon--shuffle_24"><path style="fill:rgba(255,255,255,.4)"></path></svg></button>'));
  const glyph = f.doc.querySelector<SVGElement>('path')!;
  assert.equal(f.read().shuffle, false);
  glyph.style.fill = 'rgb(38,136,235)';
  assert.equal(f.read().shuffle, true);
  glyph.style.fill = 'rgb(113,170,235)';
  assert.equal(f.read().shuffle, undefined, 'old hard-coded blue is not an active signal');
});

test('VK reads currentColor consumed by a local SVG sprite rather than the black default fill of use', () => {
  const f = fixture(`<style>:root{--vkui--color_icon_accent:#71aaeb;--vkui--color_icon_secondary:#828282}</style>
    <svg><symbol id="repeat_24"><path fill="currentColor"></path></symbol></svg>` + player(
    '<button aria-label="Повторять"><svg><use href="#repeat_24" style="fill:black;color:rgb(113,170,235)"></use></svg></button>'));
  assert.equal(f.read().repeat, 'all');
  f.doc.querySelector('symbol path')!.setAttribute('fill', 'black');
  assert.equal(f.read().repeat, undefined, 'an unpainted color declaration is not treated as the glyph color');
});

test('VK does not treat arbitrary or shared theme colors as a definite toggle state', () => {
  const f = fixture('<style>:root{--vkui--color_icon_accent:#2688eb;--vkui--color_icon_secondary:#818c99}</style>' +
    player('<button aria-label="Слушать вперемешку"><svg class="vkuiIcon--shuffle_outline_24"><path style="fill:blue"></path></svg></button>'));
  assert.equal(f.read().shuffle, undefined);
  assert.equal(f.probe('shuffle'), false);
  f.doc.documentElement.style.setProperty('--vkui--color_icon_secondary', '#2688eb');
  f.doc.querySelector<SVGElement>('path')!.style.fill = '#2688eb';
  assert.equal(f.read().shuffle, undefined);
  assert.equal(f.probe('shuffle'), false);
  assert.deepEqual(f.counts, []);
});

test('VK reads the native enabled modifier on classic scoped queue buttons only', () => {
  const f = fixture('<main><button class="audio_page_player_shuffle audio_page_player_btn_enabled">Catalogue</button></main>' +
    player(`<button id="shuffle" class="audio_page_player_shuffle" aria-label="Слушать вперемешку"></button>
      <button class="audio_page_player_repeat audio_page_player_btn_enabled" aria-label="Повторять"></button>`));
  assert.equal(f.read().shuffle, false);
  assert.equal(f.read().repeat, 'all');
  f.doc.querySelector('#shuffle')!.classList.add('audio_page_player_btn_enabled');
  assert.equal(f.read().shuffle, true);
});

test('VK reads painted aria-hidden icons and the button surrounding a marker', () => {
  const f = fixture('<style>:root{--vkui--color_icon_accent:#2688eb;--vkui--color_icon_secondary:#818c99}</style>' +
    player(`<button id="s" aria-label="Слушать вперемешку"><span class="AudioPlayer__shuffle">
        <svg aria-hidden="true" class="vkuiIcon--shuffle_outline_24"><path style="fill:#818c99"></path></svg></span></button>
      <button id="r" aria-label="Повторять"><svg aria-hidden="true" class="vkuiIcon--repeat_outline_24">
        <path style="fill:#818c99"></path></svg></button>`));
  assert.equal(f.read().shuffle, false);
  assert.equal(f.read().repeat, 'off');
  for (const path of f.doc.querySelectorAll<SVGElement>('path')) path.style.fill = '#2688eb';
  assert.equal(f.read().shuffle, true);
  assert.equal(f.read().repeat, 'all');
  f.doc.querySelector('#r svg')!.setAttribute('class', 'vkuiIcon--repeat_one_24');
  assert.equal(f.read().repeat, 'one');
  f.doc.querySelector('#s')!.setAttribute('aria-pressed', 'false');
  assert.equal(f.read().shuffle, false, 'read the semantic parent even when the class is on the child');
  f.doc.querySelector('#r svg')!.setAttribute('class', 'vkuiIcon--repeat_outline_24');
  for (const path of f.doc.querySelectorAll<SVGElement>('path')) path.style.fill = '#818c99';
  assert.equal(f.read().repeat, 'off');
});

test('VK distinguishes missing switches from an unconfirmed outline', () => {
  const f = fixture(player('<button aria-label="Повтор"><svg aria-hidden="true" class="vkuiIcon--repeat_outline_24"></svg></button>'));
  assert.equal(f.read().hasRepeat, true);
  assert.equal(f.read().hasShuffle, false);
  assert.equal(f.read().repeat, undefined);
  assert.equal(f.probe('repeat'), false);
  assert.deepEqual(f.counts, []);
});

test('VK seeks only on the current range and reports a native hit only on that range', () => {
  const f = fixture(player('<input id="seek" type="range" min="0" max="100" value="5" data-unit="seconds" data-testid="audio-player-progress">'));
  const input = f.doc.querySelector<HTMLInputElement>('#seek')!;
  const events: string[] = [];
  f.doc.addEventListener('input', (e) => { if (e.target === input) events.push(e.type); });
  f.doc.addEventListener('change', (e) => { if (e.target === input) events.push(e.type); });
  f.hit('#native-play');
  assert.equal(f.probe('seek', 'trusted', undefined, .5), false);
  f.hit('#seek');
  assert.deepEqual(JSON.parse(JSON.stringify(f.probe('seek', 'trusted', undefined, .5))), { point: { x: 110, y: 40 } });
  assert.equal(input.valueAsNumber, 5, 'a probe cannot move the range');
  assert.equal(f.probe('seek', 'click', undefined, .5), true);
  assert.equal(input.valueAsNumber, 50);
  assert.deepEqual(events, ['input', 'change']);
  assert.equal(f.probe('seek', 'click', undefined, 1.1), false);
});

test('VK sends the srcset width and matching Media Session rendition to the host', () => {
  const small = 'https://sun9-72.userapi.com/impg/small.jpg?size=80x80';
  const high = 'https://sun9-72.userapi.com/impg/large.jpg';
  const media = 'https://sun9-72.userapi.com/impg/session.jpg';
  const unrelated = 'https://sun9-72.userapi.com/impg/unrelated.jpg';
  const f = fixture(player('<img class="audio_page_player2_cover" src="' + small + '" srcset="' + small + ' 80w, ' + high + ' 600w">'));
  const session = { metadata: { title: 'Same track', artist: 'A singer', artwork: [{ src: media, sizes: '800x800' }] } };
  Object.defineProperty(f.doc.defaultView!.navigator, 'mediaSession', { value: session });
  const result = f.probe();
  assert.equal(result.artworkSizes[result.artwork.indexOf(high)], 600);
  assert.deepEqual(rankVkArtwork(result.artwork, result.artworkSizes), [media, high, small]);
  session.metadata = { title: 'Different track', artist: 'A singer', artwork: [{ src: unrelated, sizes: '1200x1200' }] };
  const again = f.probe();
  assert.deepEqual(rankVkArtwork(again.artwork, again.artworkSizes), [high, small]);
});

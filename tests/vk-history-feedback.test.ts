import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { inspectVkHistoryFeedback } from '../electron/vk-history-action.js';
import { readVkTrackId, vkHistoryTrackId } from '../src/shared/vk-site.js';

const url = 'https://vk.ru/audio-44_23';
const id = '-44_23';
const player = (trackId: string, controls: string) => '<section data-testid="MusicPlayer">'
  + '<a data-testid="MusicPlayer_Title" href="/audio' + trackId + '">Same title</a>' + controls + '</section>';
const button = (label: string, attr = '') => '<button aria-label="' + label + '" ' + attr + '></button>';
function fixture(html: string) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only' });
  Object.defineProperties(dom.window.Element.prototype, {
    getBoundingClientRect: { value: () => ({ width: 100, height: 50 }) },
    checkVisibility: { value: () => true },
  });
  const clickCount: string[] = [];
  for (const element of dom.window.document.querySelectorAll('button')) {
    element.addEventListener('click', () => {
      clickCount.push(element.getAttribute('aria-label') ?? '');
      if (element.getAttribute('aria-label') === 'Add to my music') element.setAttribute('aria-label', 'Remove from my music');
      if (element.getAttribute('aria-pressed') === 'false') element.setAttribute('aria-pressed', 'true');
    });
  }
  const probe = (set = false, action: 'favorite' | 'dislike' = 'favorite', deadline = Date.now() + 1_000, token = 'operation-a') =>
    dom.window.eval('const __name = (fn) => fn; ' + inspectVkHistoryFeedback(id, action, set, url, deadline, token));
  return { dom, clickCount, probe };
}

test('VK history canonicalizes exact signed owner IDs, never a search or unvalidated string', () => {
  assert.equal(vkHistoryTrackId('https://vk.com/music/track/-44_23?ignored=1'), id);
  assert.equal(vkHistoryTrackId('https://vk.ru/music?q=Same+title'), undefined);
  for (const invalid of ['0_1', '-01_2', '44_23/1', '44_23\n', null, { id }]) assert.equal(readVkTrackId(invalid), undefined);
});

test('set Favorite is a one-click add and subsequent requests are a no-op', () => {
  const { probe, clickCount } = fixture(player(id, button('Add to my music')));
  assert.equal(probe(), 'off');
  assert.equal(probe(true), 'sent');
  assert.equal(probe(), 'on');
  assert.equal(probe(true), 'unknown');
  assert.deepEqual(clickCount, ['Add to my music']);
});

test('same labels, current page URL, and an unrelated global mark cannot identify a recording', () => {
  const { probe, clickCount } = fixture(player('44_25', button('Add to my music')));
  assert.equal(probe(), 'missing');
  assert.equal(probe(true), 'unknown');
  assert.deepEqual(clickCount, []);
  const outside = fixture(player(id, '') + button('Add to my music'));
  assert.equal(outside.probe(true), 'unknown');
  assert.deepEqual(outside.clickCount, []);
});

test('a replaced active track between observation and mutation, and an expired dispatch, are refused', () => {
  const { dom, probe, clickCount } = fixture(player(id, button('Add to my music')));
  assert.equal(probe(), 'off');
  assert.equal(probe(true, 'favorite', Date.now() - 1), 'missing');
  dom.window.document.querySelector('a')!.setAttribute('href', '/audio44_25');
  assert.equal(probe(true), 'missing');
  assert.deepEqual(clickCount, []);
});

test('dislike requires explicit state and refuses conflicting current signals', () => {
  const unclear = fixture(player(id, button('Dislike')));
  assert.equal(unclear.probe(true, 'dislike'), 'unknown');
  assert.deepEqual(unclear.clickCount, []);
  const exact = fixture(player(id, button('Dislike', 'aria-pressed="false"')));
  assert.equal(exact.probe(false, 'dislike'), 'off');
  assert.equal(exact.probe(true, 'dislike'), 'sent');
  assert.equal(exact.probe(false, 'dislike'), 'on');
  assert.deepEqual(exact.clickCount, ['Dislike']);
  const conflicting = fixture(player(id, button('Remove from my music', 'aria-pressed="false"')));
  assert.equal(conflicting.probe(true), 'unknown');
  assert.deepEqual(conflicting.clickCount, []);
});

test('same URL in a fresh document or a superseded request cannot replay a prepared click', () => {
  const prior = fixture(player(id, button('Add to my music')));
  assert.equal(prior.probe(), 'off');
  const reloaded = fixture(player(id, button('Add to my music')));
  assert.equal(reloaded.probe(true), 'unknown');
  assert.equal(prior.probe(false, 'favorite', undefined, 'operation-b'), 'off');
  assert.equal(prior.probe(true), 'unknown');
  assert.deepEqual(prior.clickCount, []);
  assert.deepEqual(reloaded.clickCount, []);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { containQueueFocus } from '../src/player/queueFocus';

test('queue overlay contains focus in both directions and returns it to its trigger', () => {
  const { window } = new JSDOM('<main><button id="open">Open</button></main><aside tabindex="-1"><button id="close">Close</button><button disabled>Disabled</button><button id="last">Last</button></aside>');
  const doc = window.document;
  const get = <T extends HTMLElement = HTMLElement>(query: string) => doc.querySelector<T>(query)!;
  const trigger = get('#open');
  const background = get('main');
  const panel = get('aside');
  trigger.focus();
  let closed = 0;
  const cleanup = containQueueFocus(panel, [background], () => { closed++; }, trigger);
  assert.equal(background.hasAttribute('inert'), true);
  assert.equal(doc.activeElement?.id, 'close');
  get('#close').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true, bubbles: true }));
  assert.equal(doc.activeElement?.id, 'last');
  get('#last').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true }));
  assert.equal(doc.activeElement?.id, 'close');
  window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
  assert.equal(closed, 1);
  cleanup();
  assert.equal(background.hasAttribute('inert'), false);
  assert.equal(doc.activeElement, trigger);
  window.close();
});

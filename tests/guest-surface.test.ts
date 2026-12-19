import assert from 'node:assert/strict';
import test from 'node:test';
import type { BrowserWindow, WebContentsView } from 'electron';
import { mountGuestSurface, parkGuestSurface } from '../electron/guest-surface.js';

function setup(windowFocused = true, guestFocused = true) {
  const calls: string[] = [];
  const children: object[] = [];
  const contents = { isDestroyed: () => false, isFocused: () => guestFocused };
  const host = {
    isDestroyed: () => false, isFocused: () => windowFocused,
    webContents: { isDestroyed: () => false, focus: () => calls.push('host-focus') },
    contentView: { children,
      addChildView(view: object) { calls.push('add'); children.push(view); },
      removeChildView(view: object) { calls.push('remove'); children.splice(children.indexOf(view), 1); },
    },
  };
  const guest = { webContents: contents,
    setBounds(box: Electron.Rectangle) { calls.push(`bounds:${box.width}`); },
    setVisible(show: boolean) { calls.push(show ? 'show' : 'hide'); },
  };
  return { calls, contents, children, host: host as unknown as BrowserWindow, guest: guest as unknown as WebContentsView };
}

const wide = { x: 200, y: 120, width: 1100, height: 610 };
const narrow = { ...wide, width: 820 };

test('queue resize updates an already mounted native guest without rearranging it', () => {
  const { calls, children, host, guest } = setup();
  mountGuestSurface(host, guest, narrow);
  mountGuestSurface(host, guest, wide);
  mountGuestSurface(host, guest, narrow);
  assert.deepEqual(calls, ['add', 'bounds:820', 'show', 'bounds:1100', 'show', 'bounds:820', 'show']);
  assert.deepEqual(children, [guest]);
});

test('parking focused guest returns keyboard to host and removes only its native surface', () => {
  const { children, contents, calls, host, guest } = setup();
  mountGuestSurface(host, guest, wide);
  parkGuestSurface(host, guest);
  assert.deepEqual(children, []);
  assert.equal(guest.webContents, contents);
  assert.deepEqual(calls.slice(-3), ['host-focus', 'hide', 'remove']);
  mountGuestSurface(host, guest, narrow);
  assert.deepEqual(children, [guest]);
  assert.deepEqual(calls.slice(-3), ['add', 'bounds:820', 'show']);
});

test('parking does not steal focus when either the host window or the guest is not focused', () => {
  for (const [windowFocused, guestFocused] of [[false, true], [true, false]]) {
    const { host, guest, calls } = setup(windowFocused, guestFocused);
    mountGuestSurface(host, guest, wide);
    parkGuestSurface(host, guest);
    assert.deepEqual(calls.slice(-2), ['hide', 'remove']);
    assert.ok(!calls.includes('host-focus'));
  }
});

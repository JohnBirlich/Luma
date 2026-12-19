import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import type { Rectangle } from 'electron';
import { bindMacWindowCorners, MACOS_WIDGET_RADIUS, MACOS_WINDOW_RADIUS, roundedOuterRegion } from '../electron/window-corners.js';

test('the outer region removes only four symmetric corners at the actual window size', () => {
  for (const [width, height, radius] of [
    [620, 520, MACOS_WINDOW_RADIUS], [1440, 900, MACOS_WINDOW_RADIUS],
    [446, 186, MACOS_WIDGET_RADIUS], [447, 187, MACOS_WIDGET_RADIUS],
  ]) {
    const bands = roundedOuterRegion(width!, height!, radius!);
    const rows = Array.from({ length: height! }, (_, y) => bands.filter((band) => band.y <= y && y < band.y + band.height));
    for (const [y, row] of rows.entries()) {
      assert.equal(row.length, 1);
      const { x, width: bandWidth } = row[0]!;
      assert.equal(rows[height! - 1 - y]![0]!.x, x);
      assert.equal(x * 2 + bandWidth, width);
      assert(x >= 0);
      if (y >= radius! && y < height! - radius!) assert.equal(x, 0);
    }
    assert(rows[0]![0]!.x > 0);
  }
  assert.deepEqual(roundedOuterRegion(2, 1, MACOS_WINDOW_RADIUS), []);
});

function harness() {
  const events = new EventEmitter();
  const hooks = new Map<number, () => void>();
  const calls: Rectangle[][] = [];
  let bounds = { x: 100, y: 120, width: 620, height: 520 };
  let framed = false;
  let maximized = false;
  let fullscreen = false;
  let unavailable = false;
  let scaleFactor = 1;
  const screen = new EventEmitter() as EventEmitter & { getDisplayMatching(): { id: number; scaleFactor: number } };
  screen.getDisplayMatching = () => ({ id: 1, scaleFactor });
  const w = Object.assign(events, {
    getBounds: () => bounds, getContentBounds: () => framed ? { ...bounds, width: bounds.width - 1 } : bounds,
    isDestroyed: () => false, isMinimized: () => false, isMaximized: () => maximized, isFullScreen: () => fullscreen,
    setShape: (region: Rectangle[]) => { if (unavailable && region.length) throw Error('unavailable'); calls.push(region); },
    hookWindowMessage: (message: number, fn: () => void) => hooks.set(message, fn),
  });
  const controller = bindMacWindowCorners(w as never, screen as never);
  return { calls, w, hooks, screen, controller, resize(width: number, height: number) {
    bounds = { ...bounds, width, height }; w.emit('resize');
  }, frame() { framed = true; w.emit('resize'); }, maximize() { maximized = true; w.emit('maximize'); },
  unmaximize() { maximized = false; w.emit('unmaximize'); },
  fullscreen(value: boolean) { fullscreen = value; w.emit(value ? 'enter-full-screen' : 'leave-full-screen'); },
  dpi() { scaleFactor = 1.5; screen.emit('display-metrics-changed'); },
  fail() { unavailable = true; } };
}
const wait = () => new Promise(resolve => setTimeout(resolve, 210));

test('native resizing is unshaped until committed, then uses final bounds', async () => {
  const h = harness();
  h.controller.setEnabled(true);
  await wait();
  assert.deepEqual(h.calls.at(-1), roundedOuterRegion(620, 520, MACOS_WINDOW_RADIUS));
  h.hooks.get(0x0231)!();
  h.resize(680, 540);
  await wait();
  assert.deepEqual(h.calls.at(-1), []);
  h.resize(686, 542);
  h.hooks.get(0x0232)!();
  await wait();
  assert.deepEqual(h.calls.at(-1), roundedOuterRegion(686, 542, MACOS_WINDOW_RADIUS));
  h.w.emit('closed');
  assert.equal(h.screen.listenerCount('display-metrics-changed'), 0);
});

test('theme, widget, DPI, maximization and fullscreen keep the right native contour', async () => {
  const h = harness();
  h.controller.setEnabled(true);
  await wait();
  h.controller.beforeBoundsChange();
  h.resize(446, 186);
  h.controller.setWidget(true);
  assert.deepEqual(h.calls.at(-1), []);
  await wait();
  assert.deepEqual(h.calls.at(-1), roundedOuterRegion(446, 186, MACOS_WIDGET_RADIUS));
  const applied = h.calls.length;
  h.dpi();
  await wait();
  assert.equal(h.calls.length, applied + 2);
  h.controller.beforeBoundsChange();
  h.resize(620, 520);
  h.controller.setWidget(false);
  h.maximize();
  await wait();
  assert.deepEqual(h.calls.at(-1), []);
  h.unmaximize();
  await wait();
  assert.deepEqual(h.calls.at(-1), roundedOuterRegion(620, 520, MACOS_WINDOW_RADIUS));
  h.fullscreen(true);
  await wait();
  assert.deepEqual(h.calls.at(-1), []);
  h.fullscreen(false);
  await wait();
  h.controller.setEnabled(false);
  assert.deepEqual(h.calls.at(-1), []);
  h.w.emit('closed');
});

test('a non-client frame or failed OS call falls back to the unshaped window', async () => {
  const framed = harness();
  framed.frame();
  framed.controller.setEnabled(true);
  await wait();
  assert.deepEqual(framed.calls, []);
  const failed = harness();
  failed.fail();
  failed.controller.setEnabled(true);
  await wait();
  assert.deepEqual(failed.calls, [[]]);
  failed.resize(700, 530);
  await wait();
  assert.deepEqual(failed.calls, [[]]);
});

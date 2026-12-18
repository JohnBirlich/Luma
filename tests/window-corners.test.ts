import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { bindWindowCorners, needsWindowCornerMask, roundedWindowMask } from '../electron/window-corners.js';

test('applies the legacy window mask to Windows 10, leaving Windows 11 and other OSes native', () => {
  assert.equal(needsWindowCornerMask('win32', '10.0.19045'), true);
  assert.equal(needsWindowCornerMask('win32', '10.0.22000'), false);
  assert.equal(needsWindowCornerMask('win32', '10.0.26100'), false);
  assert.equal(needsWindowCornerMask('win32', '6.3.9600'), false);
  assert.equal(needsWindowCornerMask('linux', '10.0.19045'), false);
  assert.equal(needsWindowCornerMask('darwin', '10.0.19045'), false);
});

test('native shape clips all four corners without clipping straight edges, center or widget content', () => {
  for (const [width, height] of [[1440, 900], [620, 520], [446, 186], [25, 16]]) {
    const rects = roundedWindowMask(width, height);
    const contains = (x: number, y: number) => rects.some((r) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height);
    for (const x of [0, width - 1]) for (const y of [0, height - 1]) assert.equal(contains(x, y), false);
    for (let x = 0; x < width; x++) assert.equal(contains(x, Math.floor(height / 2)), true);
    for (let y = 0; y < height; y++) assert.equal(contains(Math.floor(width / 2), y), true);
    assert.ok(rects.every((r) => r.width > 0 && r.height > 0 && r.x >= 0 && r.y >= 0 && r.x + r.width <= width && r.y + r.height <= height));
    assert.deepEqual(rects.map((r) => r.y).sort((a, b) => a - b).slice(0, 4), [0, 1, 2, 3]);
  }
  assert.deepEqual(roundedWindowMask(1, 1), []);
});

function harness() {
  let width = 620;
  let height = 520;
  let scaleFactor = 1;
  let maximized = false;
  let fullscreen = false;
  let minimized = false;
  let fail = false;
  const calls: ReturnType<typeof roundedWindowMask>[] = [];
  const window = Object.assign(new EventEmitter(), {
    getBounds: () => ({ x: 10, y: 20, width, height }),
    isDestroyed: () => false,
    isFullScreen: () => fullscreen,
    isMaximized: () => maximized,
    isMinimized: () => minimized,
    setShape: (rects: ReturnType<typeof roundedWindowMask>) => {
      if (fail && rects.length) throw new Error('mask unavailable');
      calls.push(rects);
    },
  });
  const display = Object.assign(new EventEmitter(), { getDisplayMatching: () => ({ scaleFactor }) });
  return {
    calls, window, display,
    bind: (platform: NodeJS.Platform = 'win32') => bindWindowCorners(
      window as unknown as Parameters<typeof bindWindowCorners>[0],
      display as unknown as Parameters<typeof bindWindowCorners>[1],
      platform, '10.0.19045'),
    resize: (w: number, h: number) => { width = w; height = h; window.emit('resize'); },
    maximize: (enabled: boolean) => { maximized = enabled; window.emit(enabled ? 'maximize' : 'unmaximize'); },
    fullscreen: (enabled: boolean) => { fullscreen = enabled; window.emit(enabled ? 'enter-full-screen' : 'leave-full-screen'); },
    minimize: (enabled: boolean) => { minimized = enabled; window.emit(enabled ? 'minimize' : 'restore'); },
    scale: (next: number, event: 'move' | 'display-metrics-changed') => {
      scaleFactor = next;
      (event === 'move' ? window : display).emit(event);
    },
    fail: () => { fail = true; },
  };
}

test('reapplies native corners for resize and DPI changes, but maximized and fullscreen windows stay rectangular', () => {
  const mock = harness();
  mock.bind();
  assert.deepEqual(mock.calls, [roundedWindowMask(620, 520)]);
  mock.window.emit('move');
  mock.resize(620, 520);
  assert.equal(mock.calls.length, 1);
  mock.resize(900, 600);
  assert.deepEqual(mock.calls.at(-1), roundedWindowMask(900, 600));
  mock.scale(1.25, 'move');
  mock.scale(1.5, 'display-metrics-changed');
  assert.equal(mock.calls.length, 4);
  mock.maximize(true);
  assert.deepEqual(mock.calls.at(-1), []);
  mock.resize(1920, 1080);
  mock.fullscreen(true);
  mock.maximize(false);
  assert.equal(mock.calls.length, 5);
  mock.fullscreen(false);
  assert.deepEqual(mock.calls.at(-1), roundedWindowMask(1920, 1080));
  mock.minimize(true);
  mock.resize(800, 600);
  assert.equal(mock.calls.length, 6);
  mock.minimize(false);
  assert.deepEqual(mock.calls.at(-1), roundedWindowMask(800, 600));
  mock.window.emit('closed');
  assert.equal(mock.display.listenerCount('display-metrics-changed'), 0);
});

test('keeps the normal rectangular window if native shaping is unavailable or fails', () => {
  const linux = harness();
  linux.bind('linux');
  assert.equal(linux.calls.length, 0);
  assert.equal(linux.window.listenerCount('resize'), 0);
  const mock = harness();
  mock.bind();
  mock.fail();
  mock.resize(800, 600);
  assert.deepEqual(mock.calls, [roundedWindowMask(620, 520), []]);
  mock.resize(900, 600);
  assert.equal(mock.calls.length, 2);
});


test('interactive sizing drops the old mask before either dimension changes and restores only at the final size', async () => {
  const mock = harness();
  mock.bind();
  mock.window.emit('will-resize');
  assert.deepEqual(mock.calls, [roundedWindowMask(620, 520), []]);
  mock.resize(820, 420);
  mock.window.emit('will-resize');
  mock.resize(780, 430);
  mock.scale(1.25, 'move');
  assert.equal(mock.calls.length, 2, 'no size-specific mask during interactive sizing');
  await new Promise((resolve) => setTimeout(resolve, 210));
  assert.deepEqual(mock.calls, [roundedWindowMask(620, 520), [], roundedWindowMask(780, 430)]);
  mock.window.emit('closed');
});

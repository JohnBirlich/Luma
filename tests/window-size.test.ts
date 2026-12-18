import { EventEmitter } from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import { bindWindowMinimum, minimumWindowBounds } from '../electron/window-size.js';

const nextFrame = () => new Promise<void>(resolve => setImmediate(resolve));

test('minimum bounds preserve the origin and do not shrink either dimension', () => {
  const bounds = { x: -728, y: 29, width: 450, height: 900 };
  assert.deepEqual(minimumWindowBounds(bounds, [620, 520]), { ...bounds, width: 620 });
  assert.equal(minimumWindowBounds({ ...bounds, width: 620 }, [620, 520]), undefined);
});

test('native resize notifications correct invalid main bounds but leave widget and other window modes alone', async () => {
  let mode = '';
  let bounds = { x: 7, y: 29, width: 446, height: 310 };
  let corrections = 0;
  const owner = Object.assign(new EventEmitter(), {
    getBounds: () => bounds,
    getMinimumSize: () => [620, 520],
    isResizable: () => mode !== 'widget',
    isDestroyed: () => mode === 'closed',
    isMinimized: () => mode === 'minimized',
    isMaximized: () => mode === 'maximized',
    isFullScreen: () => mode === 'full',
    setBounds(value: typeof bounds) {
      bounds = value;
      corrections++;
      owner.emit('resize');
    },
  });
  bindWindowMinimum(owner);
  for (mode of ['widget', 'minimized', 'maximized', 'full', 'closed']) {
    owner.emit('resize');
    await nextFrame();
    assert.equal(corrections, 0, mode);
  }
  mode = '';
  owner.emit('resize');
  owner.emit('resized');
  await nextFrame();
  await nextFrame();
  assert.equal(corrections, 1);
  assert.deepEqual(bounds, { x: 7, y: 29, width: 620, height: 520 });
});

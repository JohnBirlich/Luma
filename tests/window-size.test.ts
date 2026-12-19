import { EventEmitter } from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import { bindWindowMinimum, minimumWindowBounds } from '../electron/window-size.js';

const nextFrame = () => new Promise<void>(resolve => setImmediate(resolve));
const minimum = [620, 520] as const;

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
    hookWindowMessage: () => {},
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
  bindWindowMinimum(owner, minimum);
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

test('interactive proposals below either limit are cancelled only in the normal player', () => {
  let resizable = true;
  const owner = Object.assign(new EventEmitter(), {
    getBounds: () => ({ x: 10, y: 20, width: 900, height: 600 }),
    isResizable: () => resizable,
    isDestroyed: () => false,
    isMinimized: () => false,
    isMaximized: () => false,
    isFullScreen: () => false,
    hookWindowMessage: () => {},
    setBounds: () => assert.fail('must not change native bounds while handling a proposal'),
  });
  bindWindowMinimum(owner, minimum);
  const propose = (width: number, height: number) => {
    let prevented = false;
    owner.emit('will-resize', { preventDefault: () => { prevented = true; } }, { x: 10, y: 20, width, height });
    return prevented;
  };
  assert.equal(propose(628, 439), true);
  assert.equal(propose(619, 700), true);
  assert.equal(propose(620, 520), false);
  assert.equal(propose(1024, 800), false);
  resizable = false;
  assert.equal(propose(446, 186), false);
});

test('native end-of-size notification repairs silently committed undersize without renderer events', async () => {
  let endSizing: (() => void) | undefined;
  let bounds = { x: -40, y: 25, width: 628, height: 600 };
  let corrections = 0;
  let resizingAllowed = true;
  const owner = Object.assign(new EventEmitter(), {
    getBounds: () => bounds,
    isResizable: () => resizingAllowed,
    isDestroyed: () => false,
    isMinimized: () => false,
    isMaximized: () => false,
    isFullScreen: () => false,
    hookWindowMessage(message: number, callback: () => void) {
      assert.equal(message, 0x0232);
      endSizing = callback;
    },
    setBounds(value: typeof bounds) {
      bounds = value;
      corrections++;
      owner.emit('resize');
    },
  });
  bindWindowMinimum(owner, minimum);
  assert.ok(endSizing);
  for (let cycle = 0; cycle < 3; cycle++) {
    bounds = { ...bounds, height: 439 };
    endSizing();
    await nextFrame();
    assert.deepEqual(bounds, { x: -40, y: 25, width: 628, height: 520 });
  }
  assert.equal(corrections, 3);

  // The sizing loop may signal its end before Chromium observes the final bounds.
  endSizing();
  await nextFrame();
  bounds = { ...bounds, height: 439 };
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(bounds.height, 520);
  assert.equal(corrections, 4);

  resizingAllowed = false;
  bounds = { ...bounds, width: 446, height: 186 };
  endSizing();
  await nextFrame();
  assert.equal(bounds.height, 186);
  owner.emit('closed');
});

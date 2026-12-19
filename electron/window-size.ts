import type { BrowserWindow, Rectangle } from 'electron';

type SizedWindow = Pick<BrowserWindow, 'getBounds' | 'setBounds' | 'isDestroyed' | 'isResizable' | 'isMinimized' | 'isMaximized' | 'isFullScreen' | 'hookWindowMessage' | 'on'>;

export function minimumWindowBounds(bounds: Rectangle, [minWidth, minHeight]: readonly number[]): Rectangle | undefined {
  const width = Math.max(bounds.width, minWidth ?? 0);
  const height = Math.max(bounds.height, minHeight ?? 0);
  if (width === bounds.width && height === bounds.height) return undefined;
  return { ...bounds, width, height };
}

// Fired after the native keyboard sizing loop, including Alt+Space → Size → Enter.
const WM_EXITSIZEMOVE = 0x0232;
const RESIZE_SETTLE_MS = 140;

export function bindWindowMinimum(owner: SizedWindow, minimum: readonly [number, number]): void {
  let queued = false;
  let moving = false;
  let correcting = false;
  let settled: ReturnType<typeof setTimeout> | undefined;
  const normalWindow = () => !owner.isDestroyed() && owner.isResizable()
    && !owner.isMinimized() && !owner.isMaximized() && !owner.isFullScreen();
  function correct() {
    if (!normalWindow() || correcting) return;
    const corrected = minimumWindowBounds(owner.getBounds(), minimum);
    if (!corrected) return;
    correcting = true;
    try { owner.setBounds(corrected); }
    finally { correcting = false; }
  }
  function check() {
    if (queued || correcting) return;
    queued = true;
    setImmediate(() => { queued = false; correct(); });
  }
  function checkWhenSettled() {
    if (correcting) return;
    clearTimeout(settled);
    settled = setTimeout(() => { settled = undefined; correct(); }, RESIZE_SETTLE_MS);
    settled.unref();
  }

  owner.on('will-resize', (event, bounds) => {
    if (!normalWindow()) return;
    moving = true;
    if (minimumWindowBounds(bounds, minimum)) event.preventDefault();
  });
  // An intermediate resize may report old bounds before Windows commits the final size.
  owner.on('resize', () => {
    if (!moving) check();
    checkWhenSettled();
  });
  function finish() {
    moving = false;
    check();
    checkWhenSettled();
  }
  owner.hookWindowMessage(WM_EXITSIZEMOVE, finish);
  owner.on('resized', finish);
  owner.on('restore', finish);
  owner.on('unmaximize', finish);
  owner.on('leave-full-screen', finish);
  owner.on('closed', () => clearTimeout(settled));
}

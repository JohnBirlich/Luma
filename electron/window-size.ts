import type { BrowserWindow, Rectangle } from 'electron';

type SizedWindow = Pick<BrowserWindow, 'getBounds' | 'setBounds' | 'getMinimumSize' | 'isDestroyed' | 'isResizable' | 'isMinimized' | 'isMaximized' | 'isFullScreen' | 'on'>;

export function minimumWindowBounds(bounds: Rectangle, [minWidth, minHeight]: readonly number[]): Rectangle | undefined {
  const width = Math.max(bounds.width, minWidth ?? 0);
  const height = Math.max(bounds.height, minHeight ?? 0);
  if (width === bounds.width && height === bounds.height) return undefined;
  return { ...bounds, width, height };
}

export function bindWindowMinimum(owner: SizedWindow): void {
  let queued = false;
  function check() {
    if (queued) return;
    queued = true;
    // The Windows system sizing menu can deliver a final size below the native
    // minimum. Check after the OS event and coalesce the notifications it emits.
    setImmediate(() => {
      queued = false;
      if (owner.isDestroyed() || !owner.isResizable() || owner.isMinimized() || owner.isMaximized() || owner.isFullScreen()) return;
      const corrected = minimumWindowBounds(owner.getBounds(), owner.getMinimumSize());
      if (corrected) owner.setBounds(corrected);
    });
  }
  owner.on('resize', check);
  owner.on('resized', check);
  owner.on('restore', check);
  owner.on('unmaximize', check);
  owner.on('leave-full-screen', check);
}

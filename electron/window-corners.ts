import type { BrowserWindow, Rectangle, Screen } from 'electron';

const CORNER_RADIUS = 12;
const RESIZE_SETTLE_MS = 140;

type ShapeWindow = Pick<BrowserWindow, 'getBounds' | 'isDestroyed' | 'isFullScreen' | 'isMaximized' | 'isMinimized' | 'setShape' | 'on' | 'once'>;
type ShapeScreen = Pick<Screen, 'getDisplayMatching' | 'on' | 'removeListener'>;

export function needsWindowCornerMask(platform: NodeJS.Platform, release: string): boolean {
  const match = /^10\.0\.(\d+)$/.exec(release);
  return platform === 'win32' && match !== null && Number(match[1]) < 22000;
}

export function roundedWindowMask(width: number, height: number): Rectangle[] {
  const radius = Math.min(CORNER_RADIUS, Math.floor(Math.min(width, height) / 2));
  if (radius < 2) return [];
  const bands: Rectangle[] = [];
  for (let y = 0; y < radius; y++) {
    // Rasterize the quarter-circle around each pixel center, in Electron's DIP coordinates.
    const inset = Math.max(0, Math.ceil(radius - 0.5 - Math.sqrt(radius ** 2 - (radius - y - 0.5) ** 2)));
    bands.push({ x: inset, y, width: width - 2 * inset, height: 1 });
    bands.push({ x: inset, y: height - y - 1, width: width - 2 * inset, height: 1 });
  }
  if (height > 2 * radius) bands.push({ x: 0, y: radius, width, height: height - 2 * radius });
  return bands;
}

export function bindWindowCorners(owner: ShapeWindow, screen: ShapeScreen, platform: NodeJS.Platform, release: string): void {
  if (!needsWindowCornerMask(platform, release) || typeof owner.setShape !== 'function') return;
  let applied = '';
  let failed = false;
  let settle: ReturnType<typeof setTimeout> | undefined;
  function refresh(): void {
    if (failed || owner.isDestroyed() || owner.isMinimized()) return;
    const rectangular = settle !== undefined || owner.isMaximized() || owner.isFullScreen();
    const bounds = owner.getBounds();
    // Chromium scales the DIP region for the current monitor when setShape is called.
    // Reapply even at the same DIP size when Windows switches DPI.
    const key = rectangular ? '' : `${bounds.width}:${bounds.height}:${screen.getDisplayMatching(bounds).scaleFactor}`;
    if (key === applied) return;
    const previous = applied;
    applied = key; // Set before the native call, which may dispatch window messages.
    try {
      owner.setShape(rectangular ? [] : roundedWindowMask(bounds.width, bounds.height));
    } catch {
      failed = true;
      if (previous) {
        try { owner.setShape([]); } catch { /* Leave the native window usable if shaping is unavailable. */ }
      }
    }
  }

  function settleAfterResize(): void {
    if (settle) clearTimeout(settle);
    settle = setTimeout(() => {
      settle = undefined;
      refresh();
    }, RESIZE_SETTLE_MS);
  }

  owner.on('will-resize', () => {
    // Drop the size-specific region before Windows changes either dimension. Leaving the
    // old region active can chop a new surface; resetting it on every tick also repaints
    // the native chrome repeatedly. The rectangular region follows the OS during sizing.
    if (failed || owner.isDestroyed()) return;
    settleAfterResize();
    refresh();
  });
  owner.on('resize', () => {
    if (failed) return;
    if (settle) settleAfterResize();
    else refresh();
  });
  owner.on('move', refresh);
  owner.on('show', refresh);
  owner.on('restore', refresh);
  owner.on('maximize', refresh);
  owner.on('unmaximize', refresh);
  owner.on('enter-full-screen', refresh);
  owner.on('leave-full-screen', refresh);
  screen.on('display-metrics-changed', refresh);
  owner.once('closed', () => {
    if (settle) clearTimeout(settle);
    screen.removeListener('display-metrics-changed', refresh);
  });
  refresh();
}

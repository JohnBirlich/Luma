import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

const LIMIT = 40;
const QUIET_MS = 140;
const SURFACES = '.title-bar,.sidebar,.player-bar,.queue-panel,.queue-menu,.widget-chrome,dialog';
const restrained = '(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce), (forced-colors: active)';
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export function glassLightMotion(dx: number, dy: number) {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  const x = clamp(dx, -LIMIT, LIMIT);
  const y = clamp(dy, -LIMIT, LIMIT);
  return { x: 48 + x, y: 34 + y / 2, energy: Math.min(0.7, 0.26 + Math.hypot(x, y) / 85) };
}

export function useLiquidGlassMotion(shell: RefObject<HTMLDivElement | null>, enabled: boolean, queue: boolean, widget: boolean) {
  const motion = useRef<((dx: number, dy: number) => void) | null>(null);
  const previous = useRef({ queue, widget });
  useEffect(() => {
    const element = shell.current;
    if (!element || !enabled) return;
    const root: HTMLDivElement = element;
    const preference = window.matchMedia(restrained);
    let frame = 0;
    let quiet = 0;
    let target: ReturnType<typeof glassLightMotion> = null;

    function clear() {
      cancelAnimationFrame(frame);
      window.clearTimeout(quiet);
      frame = 0;
      root.style.removeProperty('--glass-light-x');
      root.style.removeProperty('--glass-light-y');
      root.style.removeProperty('--glass-energy');
    }
    function aim(dx: number, dy: number) {
      if (preference.matches || !(target = glassLightMotion(dx, dy))) return;
      window.clearTimeout(quiet);
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        if (!target || preference.matches) return;
        root.style.setProperty('--glass-light-x', `${target.x}%`);
        root.style.setProperty('--glass-light-y', `${target.y}%`);
        root.style.setProperty('--glass-energy', String(target.energy));
        quiet = window.setTimeout(clear, QUIET_MS);
      });
    }
    function pointer(event: PointerEvent) {
      // Only a drag originating on Luma chrome can move its reflected light.
      if ((event.buttons & 1) === 0 || !(event.target instanceof Element) || !event.target.closest(SURFACES)) return;
      aim(event.movementX, event.movementY);
    }
    motion.current = aim;
    root.addEventListener('pointermove', pointer, { passive: true });
    preference.addEventListener('change', clear);
    const stop = window.luma?.window?.onGlassMotion?.(aim);
    return () => {
      motion.current = null;
      stop?.();
      root.removeEventListener('pointermove', pointer);
      preference.removeEventListener('change', clear);
      clear();
    };
  }, [shell, enabled]);
  useEffect(() => {
    const before = previous.current;
    previous.current = { queue, widget };
    if (before.widget !== widget) motion.current?.(widget ? 25 : -25, widget ? 24 : -24);
    else if (before.queue !== queue) motion.current?.(queue ? -32 : 32, 0);
  }, [queue, widget]);
}

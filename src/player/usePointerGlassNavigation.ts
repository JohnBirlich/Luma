import { useEffect } from 'react';
import type { RefObject } from 'react';

const IDLE = 680;
const AXES = ['x', 'y', 'width', 'height'];
const TARGET = '.hub-tabs > button[data-home-tab], .radio-views > button[data-radio-view], .sidebar .nav-group > .nav-item, .sidebar .sidebar-shortcuts > .nav-item';

export function usePointerGlassNavigation(shell: RefObject<HTMLDivElement | null>, enabled: boolean) {
  useEffect(() => {
    const root = shell.current;
    if (!root || !enabled) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce), (forced-colors: active)');
    const compact = window.matchMedia('(max-width: 700px)');
    let scope: HTMLElement | null = null;
    let last: HTMLElement | null = null;
    let pending: { button: HTMLElement; group: HTMLElement; wideRail: boolean } | null = null;
    let lastMotion = 0;
    let quiet = 0;
    let frame = 0;

    function clear() {
      if (quiet) window.clearTimeout(quiet);
      if (frame) window.cancelAnimationFrame(frame);
      quiet = frame = 0;
      pending = null;
      if (scope) {
        scope.removeAttribute('data-nav-pointer');
        for (const axis of AXES) scope.style.removeProperty(`--hover-lens-${axis}`);
      }
      scope = last = null;
    }

    function checkIdle() {
      quiet = 0;
      const remaining = IDLE - (performance.now() - lastMotion);
      if (remaining > 0) quiet = window.setTimeout(checkIdle, remaining);
      else clear();
    }

    function markMotion() {
      lastMotion = performance.now();
      if (!quiet) quiet = window.setTimeout(checkIdle, IDLE);
    }

    function paint() {
      frame = 0;
      const target = pending;
      pending = null;
      if (!target || !root?.contains(target.button) || !target.group.contains(target.button)) return clear();
      const { group, button, wideRail } = target;
      if (scope === group && last === button) return;
      const a = button.getBoundingClientRect();
      const b = group.getBoundingClientRect();
      const x = a.left - b.left - group.clientLeft + group.scrollLeft + (wideRail ? 1 : 0);
      const y = a.top - b.top - group.clientTop + group.scrollTop;
      if (scope && scope !== group) {
        scope.removeAttribute('data-nav-pointer');
        for (const axis of AXES) scope.style.removeProperty(`--hover-lens-${axis}`);
      }
      group.style.setProperty('--hover-lens-x', `${x}px`);
      group.style.setProperty('--hover-lens-y', `${y}px`);
      group.style.setProperty('--hover-lens-width', `${Math.max(0, a.width - (wideRail ? 2 : 0))}px`);
      group.style.setProperty('--hover-lens-height', `${a.height}px`);
      group.setAttribute('data-nav-pointer', '');
      scope = group;
      last = button;
    }

    function move(event: PointerEvent) {
      if (event.pointerType !== 'mouse' || reduce.matches || !(event.target instanceof Element)) return;
      const current = pending?.button ?? last;
      if (current?.contains(event.target)) { markMotion(); return; }
      const button = event.target.closest<HTMLElement>(TARGET);
      if (!button || button.matches(':disabled')) {
        if (!(pending?.group ?? scope)?.contains(event.target)) clear();
        return;
      }
      const hub = button.closest<HTMLElement>('.hub-tabs, .radio-views');
      const group = hub ?? button.closest<HTMLElement>(compact.matches ? '.nav-group' : '.sidebar-sections');
      if (!group || (!hub && compact.matches && root?.classList.contains('classic-dock'))) return clear();
      // Keep high-rate mouse input off the layout path; only the final target in a frame is painted.
      pending = { button, group, wideRail: !hub && !compact.matches };
      markMotion();
      if (!frame) frame = window.requestAnimationFrame(paint);
    }

    root.addEventListener('pointermove', move, { passive: true });
    root.addEventListener('pointerleave', clear);
    root.addEventListener('click', clear, true);
    root.addEventListener('keydown', clear, true);
    window.addEventListener('blur', clear);
    window.addEventListener('resize', clear);
    reduce.addEventListener('change', clear);
    compact.addEventListener('change', clear);
    return () => {
      clear();
      root.removeEventListener('pointermove', move);
      root.removeEventListener('pointerleave', clear);
      root.removeEventListener('click', clear, true);
      root.removeEventListener('keydown', clear, true);
      window.removeEventListener('blur', clear);
      window.removeEventListener('resize', clear);
      reduce.removeEventListener('change', clear);
      compact.removeEventListener('change', clear);
    };
  }, [shell, enabled]);
}

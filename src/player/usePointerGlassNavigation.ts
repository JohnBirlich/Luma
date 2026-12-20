import { useEffect } from 'react';
import type { RefObject } from 'react';

const IDLE = 520;
const TARGET = '.hub-tabs > button[data-home-tab], .sidebar .nav-group > .nav-item, .sidebar .sidebar-shortcuts > .nav-item';

export function usePointerGlassNavigation(shell: RefObject<HTMLDivElement | null>, enabled: boolean) {
  useEffect(() => {
    const root = shell.current;
    if (!root || !enabled) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce), (forced-colors: active)');
    const compact = window.matchMedia('(max-width: 700px)');
    let scope: HTMLElement | null = null;
    let last: HTMLElement | null = null;
    let quiet = 0;

    function clear() {
      window.clearTimeout(quiet);
      if (scope) {
        scope.removeAttribute('data-nav-pointer');
        for (const axis of ['x', 'y', 'width', 'height']) scope.style.removeProperty(`--hover-lens-${axis}`);
      }
      scope = null;
      last = null;
    }
    function move(event: PointerEvent) {
      if (event.pointerType !== 'mouse' || reduce.matches || !(event.target instanceof Element)) return;
      const button = event.target.closest<HTMLElement>(TARGET);
      if (!button || button.matches(':disabled')) {
        if (!scope?.contains(event.target)) clear();
        return;
      }
      const hub = button.closest<HTMLElement>('.hub-tabs');
      const group = hub ?? button.closest<HTMLElement>(compact.matches ? '.nav-group' : '.sidebar-sections');
      if (!group || (!hub && compact.matches && root?.classList.contains('classic-dock'))) return clear();
      // No page changes or input capture: the actual buttons still own clicks and focus.
      if (scope !== group) clear();
      scope = group;
      if (last !== button) {
        const a = button.getBoundingClientRect();
        const b = group.getBoundingClientRect();
        const wideRail = !hub && !compact.matches;
        group.style.setProperty('--hover-lens-x', `${a.left - b.left - group.clientLeft + group.scrollLeft + (wideRail ? 1 : 0)}px`);
        group.style.setProperty('--hover-lens-y', `${a.top - b.top - group.clientTop + group.scrollTop}px`);
        group.style.setProperty('--hover-lens-width', `${Math.max(0, a.width - (wideRail ? 2 : 0))}px`);
        group.style.setProperty('--hover-lens-height', `${a.height}px`);
        last = button;
      }
      group.setAttribute('data-nav-pointer', '');
      window.clearTimeout(quiet);
      quiet = window.setTimeout(clear, IDLE);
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

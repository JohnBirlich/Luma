import { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { CSSProperties, KeyboardEvent } from 'react';

const THRESHOLD = 240;
const OVERSCAN = 8;
const FOCUSABLE = 'button:not(:disabled),a[href],input:not(:disabled),[tabindex="0"]';

export function useWindowRows<T extends { id: string }, E extends HTMLElement>(
  rows: readonly T[], scrollSelector: string, stride: number, rowHeight: number, enabled = true, keepId?: string,
) {
  const virtual = enabled && rows.length > THRESHOLD;
  const ref = useRef<E>(null);
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const [focused, setFocused] = useState<string>();
  const [target, setTarget] = useState<number>();
  const height = virtual ? rows.length * stride - (stride - rowHeight) : undefined;

  useLayoutEffect(() => {
    const node = ref.current;
    const scroller = node?.closest<HTMLElement>(scrollSelector);
    if (!virtual || !node || !scroller) return;
    let frame = 0;
    const measure = () => {
      const viewport = scroller.getBoundingClientRect();
      const bounds = node.getBoundingClientRect();
      const first = Math.max(0, Math.min(rows.length - 1, Math.floor((viewport.top - bounds.top) / stride)) - OVERSCAN);
      const end = Math.max(first + 1, Math.min(rows.length, Math.ceil((viewport.bottom - bounds.top) / stride) + OVERSCAN));
      setRange(old => old[0] === first && old[1] === end ? old : [first, end]);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; measure(); }); };
    const observer = new ResizeObserver(schedule);
    observer.observe(scroller);
    if (node.parentElement) observer.observe(node.parentElement);
    const scrollOpts = { passive: true };
    scroller.addEventListener('scroll', schedule, scrollOpts);
    const endFocus = () => focusRow(rows.length - 1, true);
    node.addEventListener('luma-focus-list-end', endFocus);
    measure();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      scroller.removeEventListener('scroll', schedule);
      node.removeEventListener('luma-focus-list-end', endFocus);
    };
  }, [virtual, rows.length, stride, scrollSelector]);

  const start = virtual ? Math.min(range[0], Math.max(0, rows.length - 1)) : 0;
  const end = virtual ? Math.min(rows.length, Math.max(start + 1, range[1] || 24)) : rows.length;
  const entries = Array.from({ length: Math.max(0, end - start) }, (_, index) => start + index);
  if (virtual) {
    for (const id of [focused, keepId]) {
      if (id) { const i = rows.findIndex(row => row.id === id); if (i !== -1 && !entries.includes(i)) entries.push(i); }
    }
    if (target !== undefined && target < rows.length && !entries.includes(target)) entries.push(target);
    entries.sort((a, b) => a - b);
  }

  const elements = (row: Element) => Array.from(row.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(node => node.getClientRects().length);
  function focusRow(index: number, last: boolean) {
    const selector = '[data-window-row="' + index + '"]';
    if (!ref.current?.querySelector(selector)) flushSync(() => setTarget(index));
    const row = ref.current?.querySelector(selector);
    if (row) {
      const available = elements(row);
      available[last ? available.length - 1 : 0]?.focus();
    }
    setTarget(undefined);
  }
  function keyDown(event: KeyboardEvent<E>) {
    if (!virtual || event.key !== 'Tab' || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
    const element = event.target as HTMLElement;
    const parent = element.closest<HTMLElement>('[data-window-row]');
    if (!parent || !ref.current?.contains(parent)) return;
    const buttons = elements(parent);
    if (element !== buttons[event.shiftKey ? 0 : buttons.length - 1]) return;
    const next = Number(parent.dataset.windowRow) + (event.shiftKey ? -1 : 1);
    if (next < 0 || next >= rows.length) return;
    const selector = '[data-window-row="' + next + '"]';
    if (ref.current.querySelector(selector)) return; // Normal native Tab whenever the neighbor is mounted.
    event.preventDefault();
    focusRow(next, event.shiftKey);
  }

  const containerProps = {
    ref,
    'data-windowed': virtual ? '' : undefined,
    style: virtual ? { height, position: 'relative', display: 'block', overflowAnchor: 'none' } as CSSProperties : undefined,
    onKeyDown: keyDown,
    onFocusCapture: (event: React.FocusEvent<E>) => {
      if (!virtual) return;
      const item = (event.target as HTMLElement).closest<HTMLElement>('[data-window-row]');
      setFocused(item ? rows[Number(item.dataset.windowRow)]?.id : undefined);
    },
    onBlurCapture: (event: React.FocusEvent<E>) => {
      if (virtual && !event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(undefined);
    },
  };
  const meta = (index: number) => virtual ? {
    'data-window-row': index,
    'aria-setsize': rows.length,
    'aria-posinset': index + 1,
    style: { position: 'absolute', insetInline: 0, top: index * stride, height: rowHeight } as CSSProperties,
  } : undefined;
  return { entries, containerProps, meta, virtual };
}

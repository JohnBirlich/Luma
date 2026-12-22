const focusable = 'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

export function containQueueFocus(panel: HTMLElement, background: HTMLElement[], close: () => void, fallback: HTMLElement | null) {
  const doc = panel.ownerDocument;
  const previous = doc.activeElement as HTMLElement | null;
  const inertStates = background.map((el) => [el, el.hasAttribute('inert')] as const);
  background.forEach((el) => el.setAttribute('inert', ''));
  const focus = (el: HTMLElement) => el.focus({ preventScroll: true });
  const targets = () => [...panel.querySelectorAll<HTMLElement>(focusable)]
    .filter((el) => !el.closest('[hidden], [inert]') && el.tabIndex >= 0);
  focus(targets()[0] ?? panel);

  const handleKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape' || (event.code === 'KeyQ' && !event.altKey && !event.ctrlKey && !event.metaKey)) {
      event.preventDefault();
      if (!event.repeat) close();
      return;
    }
    if (event.key !== 'Tab') return;
    const elements = targets();
    const active = doc.activeElement;
    const index = elements.findIndex((el) => el === active);
    const row = active?.closest('[data-window-row]');
    if (!event.shiftKey && index >= 0 && index === elements.length - 1 && row
      && Number(row.getAttribute('aria-posinset')) < Number(row.getAttribute('aria-setsize'))) {
      return; // Let the virtual list mount and focus the real next row.
    }
    if (event.shiftKey && index === 0) {
      const windowed = panel.querySelector('.queue-list[data-windowed]');
      if (windowed) {
        event.preventDefault();
        windowed.dispatchEvent(new (doc.defaultView?.Event ?? Event)('luma-focus-list-end'));
        return;
      }
    }
    if (!elements.length || index === -1 || (event.shiftKey ? index === 0 : index === elements.length - 1)) {
      event.preventDefault();
      focus((event.shiftKey ? elements.at(-1) : elements[0]) ?? panel);
    }
  };
  const keys = doc.defaultView ?? doc;
  keys.addEventListener('keydown', handleKey as EventListener, true);
  return () => {
    keys.removeEventListener('keydown', handleKey as EventListener, true);
    for (const [el, alreadyInert] of inertStates) el.toggleAttribute('inert', alreadyInert);
    const target = previous && previous !== doc.body && previous.isConnected && !panel.contains(previous) ? previous : fallback;
    if (target?.isConnected && (panel.contains(doc.activeElement) || doc.activeElement === doc.body)) focus(target);
  };
}

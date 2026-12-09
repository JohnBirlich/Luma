/**
 * A deliberately small synchronous emitter. One broken listener must never stop the
 * others, because a single service's UI bug would otherwise silence the whole core.
 */
export class EventBus<Event> {
  private readonly listeners = new Set<(event: Event) => void>();

  subscribe(listener: (event: Event) => void) {
    this.listeners.add(listener);
    let live = true;
    return () => {
      if (!live) return;
      live = false;
      this.listeners.delete(listener);
    };
  }

  emit(event: Event) {
    for (const listener of [...this.listeners]) {
      try { listener(event); } catch { /* a listener's own failure is not the bus's */ }
    }
  }

  clear() { this.listeners.clear(); }

  get size() { return this.listeners.size; }
}

export interface PlaybackClock {
  read(): number;
  subscribe(listener: () => void): () => void;
}

export function createPlaybackClock() {
  let seconds = 0;
  const listeners = new Set<() => void>();
  return {
    read: () => seconds,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    publish(position: number) {
      if (!Number.isFinite(position) || position < 0 || position === seconds) return;
      seconds = position;
      for (const listener of listeners) listener();
    },
  };
}

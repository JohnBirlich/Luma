import type { QueueState } from './queue.js';

interface LocalAttempt {
  requested?: boolean;
  failedIds?: Set<string>;
  track: { id: string; online?: unknown };
}

/** Consume this attempt once; the media error and rejected play promise may report the same failure. */
export function claimLocalFailure(deck: LocalAttempt, current: LocalAttempt | null, code?: number, name?: string) {
  if (current !== deck || !deck.requested || deck.track.online || name === 'AbortError' || name === 'NotAllowedError') return;
  // MEDIA_ERR_DECODE / MEDIA_ERR_SRC_NOT_SUPPORTED, or an unsupported source reported by play() alone.
  if (code !== 3 && code !== 4 && !(code == null && name === 'NotSupportedError')) return;
  deck.requested = false;
  const chain = deck.failedIds ?? new Set<string>();
  deck.failedIds = undefined;
  chain.add(deck.track.id);
  return chain;
}

export function nextAfterLocalFailure(queue: QueueState, failedId: string, failedIds: ReadonlySet<string>) {
  if (queue.currentId !== failedId || queue.repeat === 'one') return null;
  const index = queue.order.indexOf(failedId);
  if (index < 0) return null;
  const count = queue.repeat === 'all' ? queue.order.length - 1 : queue.order.length - index - 1;
  for (let step = 1; step <= count; step++) {
    const id = queue.order[(index + step) % queue.order.length];
    if (!failedIds.has(id)) return id;
  }
  return null;
}

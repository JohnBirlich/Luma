import type { EventBus } from './event-bus.js';
import type { MusicProviderId, MusicSnapshot, MusicState } from './types.js';

export interface MusicStateEvent {
  readonly state: MusicState;
  readonly previous?: MusicState;
}

/** Fields that make two readings "the same snapshot" for debounce purposes. */
const signature = (snapshot: MusicSnapshot) => JSON.stringify([
  snapshot.title ?? '', snapshot.artist ?? '', snapshot.playing, snapshot.position ?? null, snapshot.duration ?? null,
  snapshot.volume ?? null, snapshot.muted ?? null, snapshot.repeat ?? null, snapshot.shuffle ?? null,
  snapshot.liked ?? null, snapshot.disliked ?? null, snapshot.favorite ?? null,
  (snapshot.capabilities ?? []).slice().sort(), snapshot.artwork ?? '',
]);

/**
 * Holds the last reading of every service and decides when a reading is worth telling
 * the rest of the app about.
 *
 * Two protections live here:
 * * a reading whose revision is not newer than the stored one is dropped — a slow poll
 *   that answers after a newer one must not move the world backwards;
 * * identical readings inside the debounce window are coalesced, so three services
 *   polling twice a second do not turn into a render loop.
 */
export class MusicStateManager {
  private readonly latest = new Map<MusicProviderId, MusicState>();
  private readonly revisions = new Map<MusicProviderId, number>();
  private readonly signatures = new Map<MusicProviderId, string>();
  private readonly emittedAt = new Map<MusicProviderId, number>();

  constructor(private readonly bus: EventBus<MusicStateEvent>, private readonly debounceMs = 250) {}

  /**
   * @param revision the adapter's own monotonic counter for this page; omit to let the
   * manager assign one. A lower value than the stored one is a stale reading.
   */
  publish(provider: MusicProviderId, snapshot: MusicSnapshot, options: { revision?: number; at?: number } = {}): MusicState | undefined {
    const at = options.at ?? Date.now();
    const stored = this.revisions.get(provider) ?? 0;
    const revision = options.revision ?? stored + 1;
    if (revision <= stored && this.latest.has(provider)) return undefined;
    const previous = this.latest.get(provider);
    const state: MusicState = { ...snapshot, provider, revision, at };
    this.latest.set(provider, state);
    this.revisions.set(provider, revision);
    const next = signature(snapshot);
    const lastEmit = this.emittedAt.get(provider);
    const same = this.signatures.get(provider) === next;
    if (same && lastEmit !== undefined && at - lastEmit < this.debounceMs) return state;
    this.signatures.set(provider, next);
    this.emittedAt.set(provider, at);
    this.bus.emit(previous ? { state, previous } : { state });
    return state;
  }

  get(provider: MusicProviderId) { return this.latest.get(provider); }

  all(): MusicState[] { return [...this.latest.values()]; }

  /** A reading older than `maxAge` is not evidence of anything; the page may be asleep. */
  isFresh(state: MusicState | undefined, now = Date.now(), maxAge = 5_000) {
    return !!state && now - state.at <= maxAge;
  }

  clear(provider?: MusicProviderId) {
    if (provider) {
      this.latest.delete(provider);
      this.revisions.delete(provider);
      this.signatures.delete(provider);
      this.emittedAt.delete(provider);
      return;
    }
    this.latest.clear();
    this.revisions.clear();
    this.signatures.clear();
    this.emittedAt.clear();
  }
}

import type { CommandRouter } from './command-router.js';
import type { MusicProviderId, MusicState } from './types.js';

/**
 * «Звук один»: the rule Luma already follows, expressed once for all services.
 *
 * When a service becomes audible, every *other* service that reports playing is paused
 * through the same router — so the pause is subject to capabilities, timeouts and error
 * codes like any other command, and a service that refuses to pause cannot break the one
 * that started playing.
 */
export class PlaybackCoordinator {
  private readonly sounding = new Set<MusicProviderId>();
  private readonly pausedAt = new Map<MusicProviderId, number>();
  private running = false;

  constructor(private readonly router: CommandRouter, private readonly enabled = true, private readonly throttleMs = 1_200) {}

  async observe(state: MusicState, all: readonly MusicState[]): Promise<void> {
    if (!this.enabled) return;
    if (!state.playing) {
      this.sounding.delete(state.provider);
      return;
    }
    if (this.sounding.has(state.provider) || this.running) return;
    this.sounding.add(state.provider);
    const others = all.filter((other) => other.provider !== state.provider && other.playing);
    if (!others.length) return;
    this.running = true;
    try {
      for (const other of others) {
        await this.router.execute(other.provider, { kind: 'pause' });
        this.sounding.delete(other.provider);
      }
    } finally {
      this.running = false;
    }
  }

  /**
   * The steady state, checked on every poll: if two services report playing at once, the
   * one that started later keeps the sound and the others are asked to pause. A service
   * that refuses is retried, but no more often than once per `throttleMs`, so a page that
   * ignores the press is not hammered twice a second.
   */
  async reconcile(all: readonly MusicState[], now = Date.now()): Promise<void> {
    if (!this.enabled) return;
    const audible = all.filter((state) => state.playing).sort((a, b) => b.at - a.at);
    if (audible.length < 2) return;
    for (const loser of audible.slice(1)) {
      const last = this.pausedAt.get(loser.provider) ?? 0;
      if (now - last < this.throttleMs) continue;
      this.pausedAt.set(loser.provider, now);
      await this.router.execute(loser.provider, { kind: 'pause' });
      this.sounding.delete(loser.provider);
    }
  }

  forget(provider: MusicProviderId) {
    this.sounding.delete(provider);
    this.pausedAt.delete(provider);
  }

  clear() {
    this.sounding.clear();
    this.pausedAt.clear();
  }

  get audible() { return [...this.sounding]; }
}

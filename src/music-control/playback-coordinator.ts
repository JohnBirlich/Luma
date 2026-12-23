import type { MusicProviderId } from './types.js';

export type PlaybackSource = 'local' | MusicProviderId;
export interface PlaybackReading {
  readonly provider: PlaybackSource;
  readonly playing: boolean;
}

/**
 * The stage follows actual playback, not navigation or a repeated poll of the same state.
 * Only a false-to-true edge claims the stage. A pause keeps the last owner until that
 * source disappears, unless another source is already sounding.
 */
export class PlaybackCoordinator {
  private readings = new Map<PlaybackSource, PlaybackReading>();
  private readonly started = new Map<PlaybackSource, number>();
  private readonly pausedAt = new Map<PlaybackSource, number>();
  private readonly pending = new Map<PlaybackSource, Promise<boolean>>();
  private order = 0;
  private selected: PlaybackSource = 'local';

  constructor(private readonly pause: (source: PlaybackSource) => Promise<boolean>, private readonly throttleMs = 1_200) {}

  update(readings: readonly PlaybackReading[], now = Date.now(), arbitrate = true): PlaybackSource {
    const next = new Map(readings.map((reading) => [reading.provider, reading]));
    for (const [source, reading] of next) {
      if (reading.playing && !this.readings.get(source)?.playing) {
        this.started.set(source, ++this.order);
        this.pausedAt.delete(source);
      } else if (!reading.playing) {
        this.started.delete(source);
        this.pausedAt.delete(source);
      }
    }
    for (const source of this.readings.keys()) {
      if (!next.has(source)) {
        this.started.delete(source);
        this.pausedAt.delete(source);
      }
    }
    this.readings = next;

    const active = this.audible.sort((a, b) => (this.started.get(b) ?? 0) - (this.started.get(a) ?? 0));
    if (active[0]) this.selected = active[0];
    else if (!this.readings.has(this.selected)) this.selected = 'local';

    // Explicit handoffs sample without dispatching the routine arbitration pass.
    if (arbitrate) for (const source of active.slice(1)) {
      const last = this.pausedAt.get(source);
      if (last !== undefined && now - last < this.throttleMs) continue;
      this.pausedAt.set(source, now);
      void this.pauseOne(source);
    }
    return this.selected;
  }

  /** Preparing a play intent pauses known conflicting sources without pretending it started. */
  async prepare(next: PlaybackSource): Promise<boolean> {
    const results = await Promise.all(this.audible.filter((source) => source !== next).map((source) => this.pauseOne(source)));
    return results.every(Boolean);
  }

  select(source: PlaybackSource) {
    if (!this.readings.has(source) || this.audible.some(other => other !== source)) return false;
    this.selected = source;
    return true;
  }

  async stopAll(): Promise<boolean> {
    // Also cancel any local play intent that is still loading and therefore not audible.
    const sources = new Set<PlaybackSource>(['local', ...this.audible]);
    const results = await Promise.all([...sources].map((source) => this.pauseOne(source)));
    return results.every(Boolean);
  }

  private pauseOne(source: PlaybackSource): Promise<boolean> {
    const running = this.pending.get(source);
    if (running) return running;
    // Dispatch immediately while the observation is current. The backend must use an
    // idempotent pause, since a source can stop after sampling and before IPC runs.
    let paused: Promise<boolean>;
    try { paused = this.pause(source).catch(() => false); }
    catch { paused = Promise.resolve(false); }
    this.pending.set(source, paused);
    void paused.then(() => {
      if (this.pending.get(source) === paused) this.pending.delete(source);
    });
    return paused;
  }

  clear() {
    this.readings.clear();
    this.started.clear();
    this.pausedAt.clear();
    this.pending.clear();
    this.selected = 'local';
  }

  get owner() { return this.selected; }
  get audible() { return [...this.readings.values()].filter((reading) => reading.playing).map((reading) => reading.provider); }
}

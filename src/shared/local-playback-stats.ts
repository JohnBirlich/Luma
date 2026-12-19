/** A per-deck lifetime; a pause or buffer refill never starts another listen. */
export class LocalPlaybackStatistics {
  private counted = false;
  private previous?: { position: number; now: number; rate: number };
  private pending = 0;

  start(countTrack: boolean): boolean {
    if (!countTrack || this.counted) return false;
    this.counted = true;
    return true;
  }

  sample(position: number, now: number, rate: number): number {
    if (![position, now, rate].every(Number.isFinite) || position < 0 || rate <= 0) return this.flush();
    const previous = this.previous;
    this.previous = { position, now, rate };
    if (previous) {
      const elapsed = (now - previous.now) / 1000;
      const progressed = (position - previous.position) / rate;
      // Do not turn a seek, suspend or buffered interval into listening time.
      if (previous.rate === rate && elapsed > 0 && elapsed <= 3.6 && progressed > 0 && progressed <= elapsed + .18) {
        this.pending += Math.min(elapsed, progressed);
      }
    }
    return this.pending >= 2 ? this.take() : 0;
  }

  /** Flush the fractional tail without resetting the track identity. */
  flush(): number {
    this.previous = undefined;
    return this.take();
  }

  /** Natural end (including repeat one) makes the next start a new listen. */
  end(): number {
    this.counted = false;
    return this.flush();
  }

  private take(): number {
    const seconds = this.pending;
    this.pending = 0;
    return seconds;
  }
}

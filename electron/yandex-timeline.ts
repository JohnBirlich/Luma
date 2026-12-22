import type { WebProbeResult } from './web-player.js';

type Identity = Pick<WebProbeResult, 'title' | 'artist' | 'titleLink'>;
type Clock = Identity & { position: number; duration: number };

export function yandexSameIdentity(a: Identity, b: Identity) {
  return !!a.title && a.title === b.title && !!a.artist && a.artist === b.artist
    && (!a.titleLink || !b.titleLink || a.titleLink === b.titleLink);
}

function asClock(probe: WebProbeResult): Clock | undefined {
  const { position, duration } = probe;
  return position !== undefined && duration !== undefined && duration > 0 && position <= duration + 1
    ? { title: probe.title, artist: probe.artist, titleLink: probe.titleLink, position, duration }
    : undefined;
}

function withoutClock(probe: WebProbeResult): WebProbeResult {
  const { position, duration, timingSource, mediaSeekable, positionFromInputOnly, ...rest } = probe;
  const { progress, ...controls } = rest.controls;
  return { ...rest, controls };
}

/** Yandex can publish new Media Session credits before its old DOM timing labels disappear. */
export class YandexTimelineGuard {
  private latest?: Clock;
  private generation?: number;

  // Command probes check but do not mutate the last clock retained by the regular poll.
  check(probe: WebProbeResult, generation: number): WebProbeResult {
    const clock = asClock(probe);
    if (!clock) return withoutClock(probe);
    const previous = this.generation === generation ? this.latest : undefined;
    if (!previous || yandexSameIdentity(previous, probe) || probe.timingSource === 'media') return probe;
    const retainedDuration = Math.abs(previous.duration - clock.duration) <= 1.05;
    const cleanRestart = previous.position >= 4 && clock.position <= 1;
    return retainedDuration && !cleanRestart ? withoutClock(probe) : probe;
  }

  observe(probe: WebProbeResult, generation: number): WebProbeResult {
    const admitted = this.check(probe, generation);
    if (this.generation !== generation) {
      this.generation = generation;
      this.latest = undefined;
    }
    const clock = asClock(admitted);
    if (clock?.title && clock.artist) this.latest = clock;
    return admitted;
  }
}

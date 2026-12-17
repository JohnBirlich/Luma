import type { WebNowPlaying, WebPlaybackSample } from './web-site';

/** A short bounded bracket; sleeping, a frozen guest or a missed poll never charges time. */
const MAX_GAP_MS = 3_600;

type Identity = Pick<WebNowPlaying, 'title' | 'artist' | 'link'>;

export interface WebPlaybackClock {
  marker?: Pick<WebPlaybackSample, 'guest' | 'at'>;
  previous?: { sample: WebPlaybackSample; track: WebNowPlaying };
  identity?: Identity;
  counted: boolean;
}

export const initialWebPlaybackClock: WebPlaybackClock = { counted: false };

const normalize = (value: string) => value.normalize('NFKC').trim().toLowerCase();
const sameTrack = (a: Identity, b: Identity) => (a.link && b.link ? a.link === b.link
  : normalize(a.title) === normalize(b.title) && (!a.artist || !b.artist || normalize(a.artist) === normalize(b.artist)));

/**
 * Counts each confirmed track start once across duplicate samples, pause/resume and covers
 * arriving late. Audible time uses the host's monotonic clock, never a seekable playhead.
 */
export function observeWebPlayback(clock: WebPlaybackClock, sample?: WebPlaybackSample, track?: WebNowPlaying) {
  const empty = { starts: 0, milliseconds: 0 };
  if (!sample || !Number.isFinite(sample.at)) return { clock: { ...clock, previous: undefined }, ...empty };
  const sameGuest = clock.marker?.guest === sample.guest;
  if (sameGuest && clock.marker && sample.at <= clock.marker.at) return { clock, ...empty };
  if (!sameGuest) clock = initialWebPlaybackClock;
  if (!track?.title) return { clock: { ...clock, marker: sample, previous: undefined }, ...empty };

  const last = clock.previous;
  const gap = last ? sample.at - last.sample.at : 0;
  const continuous = !!last && gap > 0 && gap <= MAX_GAP_MS;
  const same = !!clock.identity && sameTrack(clock.identity, track);
  const position = track.position;
  const previousPosition = last?.track.position;
  const moved = continuous && same && position !== undefined && previousPosition !== undefined
    && position > previousPosition && position - previousPosition <= gap / 1_000 + 1;
  const untilEnd = last?.track.duration !== undefined && previousPosition !== undefined
    ? last.track.duration - previousPosition : undefined;
  const looped = continuous && same && last.track.playing && track.playing && track.repeat === 'one'
    && sample.audible && last.sample.audible && (last.track.duration ?? 0) > 8
    && untilEnd !== undefined && untilEnd >= 0 && position !== undefined && position <= 3
    && Math.abs(untilEnd + position - gap / 1_000) <= 0.6;
  const counted = same && !looped && clock.counted;
  const starts = !counted && track.playing && (sample.audible || moved) ? 1 : 0;
  const milliseconds = continuous && last.track.playing && track.playing && last.sample.audible && sample.audible ? gap : 0;
  const identity = {
    title: track.title,
    artist: track.artist || (same ? clock.identity?.artist ?? '' : ''),
    link: track.link ?? (same ? clock.identity?.link : undefined),
  };
  return {
    clock: { marker: sample, previous: { sample, track }, identity, counted: counted || starts === 1 },
    starts,
    milliseconds,
  };
}

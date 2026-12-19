import type { WebNowPlaying, WebPlaybackSample, WebSiteState } from './web-site';

/** A short bounded bracket; sleeping, a frozen guest or a missed poll never charges time. */
const MAX_GAP_MS = 3_600;

type Identity = Pick<WebNowPlaying, 'title' | 'artist' | 'link'>;

export interface WebPlaybackClock {
  marker?: Pick<WebPlaybackSample, 'guest' | 'at'>;
  previous?: { sample: WebPlaybackSample; track?: WebNowPlaying };
  identity?: Identity;
  counted: boolean;
}

export const initialWebPlaybackClock: WebPlaybackClock = { counted: false };

const normalize = (value: string) => value.normalize('NFKC').trim().toLowerCase();
export const sameWebTrack = (a: Identity, b: Identity) => (a.link && b.link ? a.link === b.link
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
  const last = clock.previous;
  const gap = last ? sample.at - last.sample.at : 0;
  const continuous = !!last && gap > 0 && gap <= MAX_GAP_MS;
  // Host audio is independent of page metadata. Never fill gaps, charge a single
  // sample, or let unidentified sound inflate the number of tracks started.
  const milliseconds = continuous && last.sample.audible && sample.audible ? gap : 0;
  if (!track?.title) return { clock: { ...clock, marker: sample, previous: { sample } }, starts: 0, milliseconds };

  const same = !!clock.identity && sameWebTrack(clock.identity, track);
  const position = track.position;
  const previousTrack = last?.track;
  const previousPosition = previousTrack?.position;
  const moved = continuous && same && position !== undefined && previousPosition !== undefined
    && position > previousPosition && position - previousPosition <= gap / 1_000 + 1;
  const untilEnd = previousTrack?.duration !== undefined && previousPosition !== undefined
    ? previousTrack.duration - previousPosition : undefined;
  const looped = continuous && same && previousTrack?.playing && track.playing && track.repeat === 'one'
    && sample.audible && last.sample.audible && (previousTrack.duration ?? 0) > 8
    && untilEnd !== undefined && untilEnd >= 0 && position !== undefined && position <= 3
    && Math.abs(untilEnd + position - gap / 1_000) <= 0.6;
  const counted = same && !looped && clock.counted;
  const starts = !counted && track.playing && (sample.audible || moved) ? 1 : 0;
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

/** Statistics follows host samples even if the player cannot yet name the track. */
export function observeWebSiteSession(clock: WebPlaybackClock, session?: WebStatisticsSession) {
  const state = session?.state;
  if (state?.phase !== 'ready' || state.signIn || session?.resetting) return observeWebPlayback(clock);
  return observeWebPlayback(clock, state.sample, state.track);
}

export interface WebStatisticsSession {
  resetting: boolean;
  state: Pick<WebSiteState, 'phase' | 'signIn' | 'warn' | 'sample' | 'track'>;
}

/** An opened site isn't proof of authentication: even guest accounts can preview music. */
export function webSessionStatus(session?: WebStatisticsSession) {
  const state = session?.state;
  if (session?.resetting) return 'resetting';
  if (!state || state.phase === 'closed') return 'closed';
  if (state.phase === 'failed') return 'failed';
  if (state.signIn) return 'sign-in';
  if (state.phase === 'loading') return 'loading';
  if (state.warn) return 'player-missing';
  return 'open';
}

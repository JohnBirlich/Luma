import type { PlaybackProps } from '../components/PlaybackControls';
import type { MusicCapabilities, MusicState } from '../music-control/types';
import type { Repeat } from '../shared/queue';

export interface ServiceControlsInput {
  readonly source: 'vk' | 'web';
  readonly providerName?: string;
  readonly capabilities: MusicCapabilities;
  readonly state?: MusicState;
  readonly playing: boolean;
  readonly elapsed: number;
  readonly duration: number;
  readonly volume: number;
  readonly shuffle: boolean;
  readonly repeat: Repeat;
  readonly repeatKnown?: boolean;
  readonly shuffleKnown?: boolean;
  togglePlay(): void;
  previous(): void;
  next(): void;
  seek(seconds: number): void;
  toggleShuffle(): void;
  toggleRepeat(): void;
  toggleMute(): void;
  setVolume(volume: number): void;
  toggleLike?(): void;
  toggleDislike?(): void;
  toggleFavorite?(): void;
}

const offers = (capabilities: MusicCapabilities, feature: 'play' | 'pause' | 'next' | 'previous' | 'seek' | 'volume' | 'mute' | 'repeat' | 'shuffle' | 'like' | 'dislike' | 'favorite') =>
  capabilities.declared.has(feature) && capabilities.available.has(feature);

/**
 * The dock, the stage and the desktop widget show one set of controls for every player.
 * Which of them are shown for a service is decided by what that service reported — not by
 * the service's name — so a missing switch simply is not drawn, and a service that grows a
 * new one gets it without a second copy of this mapping.
 */
export function servicePlaybackProps(input: ServiceControlsInput): PlaybackProps {
  const { capabilities: caps, state } = input;
  const like = offers(caps, 'like') && input.toggleLike;
  const dislike = offers(caps, 'dislike') && input.toggleDislike;
  const favorite = offers(caps, 'favorite') && input.toggleFavorite;
  const providerName = input.source === 'web' ? { providerName: input.providerName || 'Сервис' } : {};
  return {
    source: input.source,
    hasTrack: true,
    canToggle: offers(caps, 'play') || offers(caps, 'pause'),
    playing: input.playing,
    elapsed: input.elapsed,
    duration: input.duration,
    seekable: offers(caps, 'seek') && input.duration > 0,
    shuffle: input.shuffle,
    canShuffle: offers(caps, 'shuffle'),
    shuffleKnown: input.shuffleKnown,
    repeat: input.repeat,
    canRepeat: offers(caps, 'repeat'),
    repeatKnown: input.repeatKnown,
    volume: input.volume,
    muted: state?.muted,
    canVolume: offers(caps, 'volume'),
    canMute: offers(caps, 'mute'),
    hasPrevious: offers(caps, 'previous'),
    hasNext: offers(caps, 'next'),
    ...(like ? { siteLike: { liked: state?.liked === true, toggle: like, ...providerName } } : {}),
    ...(dislike ? { siteDislike: { disliked: state?.disliked === true, toggle: dislike, ...providerName } } : {}),
    ...(favorite ? { siteFavorite: { selected: state?.favorite === true, toggle: favorite, ...providerName } } : {}),
    togglePlay: input.togglePlay,
    previous: input.previous,
    next: input.next,
    seek: input.seek,
    toggleShuffle: input.toggleShuffle,
    toggleRepeat: input.toggleRepeat,
    toggleMute: input.toggleMute,
    setVolume: input.setVolume,
  };
}

/**
 * The panes speak their service's own action names; the core speaks neutral commands.
 * Navigation (`back`, `reload`, `home`, `login`, `music`) is not music control and stays
 * with the pane, which is why it answers `undefined` here.
 */
export function musicCommandFor(
  action: string,
  ratio?: number,
  duration?: number,
): import('../music-control/types').MusicCommand | undefined {
  switch (action) {
    case 'previous': return { kind: 'previous' };
    case 'next': return { kind: 'next' };
    case 'toggle': return { kind: 'toggle' };
    case 'play': return { kind: 'play' };
    case 'pause': return { kind: 'pause' };
    case 'mute': return { kind: 'mute' };
    case 'like': return { kind: 'toggleLike' };
    case 'dislike': return { kind: 'toggleDislike' };
    case 'favorite': return { kind: 'toggleFavorite' };
    case 'shuffle': return { kind: 'toggleShuffle' };
    case 'repeat': return { kind: 'cycleRepeat' };
    case 'volume': return ratio === undefined ? undefined : { kind: 'volume', level: ratio };
    // A ratio is what both players accept; the core works in seconds, so the track's own
    // duration is the translation — never a guess at a second mechanism.
    case 'seek': return ratio === undefined || !(duration && duration > 0) ? undefined : { kind: 'seek', position: ratio * duration };
    default: return undefined;
  }
}

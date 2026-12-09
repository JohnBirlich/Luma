import { featureSet } from '../adapter.js';
import type { MusicAdapter } from '../adapter.js';
import type { MusicCommand, MusicFeature, MusicSnapshot, MusicProviderId } from '../types.js';
import type { WebSiteAction, WebSiteId, WebSiteState } from '../../shared/web-site.js';

export interface WebAdapterPort {
  readonly site: WebSiteId;
  /** The guest's published state, or `undefined` when another service (or nothing) is open. */
  state(): WebSiteState | undefined;
  command(action: WebSiteAction, ratio?: number): Promise<boolean>;
  controllable(): boolean;
}

const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);

/**
 * The mechanics both web services share: one guest, one preload channel, the site's own
 * transport, its own progress bar and its own switches. What differs between the two
 * services is only *which* switches exist, and that is passed in by the caller — never
 * guessed here.
 */
export function createWebAdapter(id: MusicProviderId, port: WebAdapterPort, declared: readonly MusicFeature[]): MusicAdapter {
  const own = () => {
    const state = port.state();
    return state && state.phase !== 'closed' ? state : undefined;
  };
  const track = () => own()?.track;

  return {
    id,
    declared: featureSet(declared),
    snapshot(): MusicSnapshot | undefined {
      const state = own();
      const now = state?.track;
      if (!now) return undefined;
      const capabilities: MusicFeature[] = [];
      if (port.controllable() && state?.phase === 'ready') {
        capabilities.push('play', 'pause', 'next', 'previous');
        if ((now.duration ?? 0) > 0) capabilities.push('seek');
        if (now.volume !== undefined) capabilities.push('volume');
        if (now.muted !== undefined) capabilities.push('mute');
        if (now.repeat !== undefined) capabilities.push('repeat');
        if (now.shuffle !== undefined) capabilities.push('shuffle');
        if (now.liked !== undefined) capabilities.push('like');
        if (now.disliked !== undefined) capabilities.push('dislike');
        if (now.favorite !== undefined) capabilities.push('favorite');
      }
      return {
        title: now.title, artist: now.artist, playing: now.playing,
        ...(now.position !== undefined ? { position: now.position } : {}),
        ...(now.duration !== undefined ? { duration: now.duration } : {}),
        ...(now.volume !== undefined ? { volume: now.volume } : {}),
        ...(now.muted !== undefined ? { muted: now.muted } : {}),
        ...(now.repeat !== undefined ? { repeat: now.repeat } : {}),
        ...(now.shuffle !== undefined ? { shuffle: now.shuffle } : {}),
        ...(now.liked !== undefined ? { liked: now.liked } : {}),
        ...(now.disliked !== undefined ? { disliked: now.disliked } : {}),
        ...(now.favorite !== undefined ? { favorite: now.favorite } : {}),
        capabilities,
      };
    },
    async execute(command: MusicCommand) {
      const now = track();
      switch (command.kind) {
        case 'play': return now?.playing === true || port.command('toggle');
        // The page has a single transport button: pausing a service that is already
        // silent would start it, so an idle service answers without a press.
        case 'pause': return now?.playing === true ? port.command('toggle') : true;
        case 'toggle': return port.command('toggle');
        case 'next': return port.command('next');
        case 'previous': return port.command('previous');
        case 'seek': {
          const duration = now?.duration ?? 0;
          if (!(duration > 0)) return false;
          return port.command('seek', clamp01(command.position / duration));
        }
        case 'volume': return port.command('volume', clamp01(command.level));
        case 'mute': return port.command('mute');
        case 'toggleShuffle': return port.command('shuffle');
        case 'cycleRepeat': return port.command('repeat');
        case 'toggleLike': return port.command('like');
        case 'toggleDislike': return port.command('dislike');
        case 'toggleFavorite': return port.command('favorite');
        default: return false;
      }
    },
    dispose() { /* the pane owns the guest */ },
  };
}

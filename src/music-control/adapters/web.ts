import type { ProviderCommandRequest, ProviderCommandResult } from '../../shared/provider-command.js';
import { featureSet } from '../adapter.js';
import type { MusicAdapter } from '../adapter.js';
import type { MusicCommand, MusicFeature, MusicSnapshot, MusicProviderId } from '../types.js';
import type { WebSiteAction, WebSiteId, WebSiteState } from '../../shared/web-site.js';

export interface WebAdapterPort {
  readonly site: WebSiteId;
  /** The guest's published state, or `undefined` when another service (or nothing) is open. */
  state(): WebSiteState | undefined;
  command(action: WebSiteAction, ratio?: number, request?: ProviderCommandRequest): Promise<boolean | ProviderCommandResult>;
  cancel?(requestId: string): void;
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
      if (!now) {
        if (state?.phase !== 'ready' || state.signIn || state.playbackPlaying !== true) return undefined;
        return { playing: true, capabilities: port.controllable() && state.playbackCanPause ? ['pause'] : [] };
      }
      const capabilities: MusicFeature[] = [];
      if (port.controllable() && state?.phase === 'ready') {
        const transport = now.transport;
        // Real guest snapshots declare found controls. An older snapshot without this
        // field retains compatibility until it is replaced by the next probe.
        if (!transport || transport.toggle) capabilities.push('play', 'pause');
        if (!transport || transport.next) capabilities.push('next');
        if (!transport || transport.previous) capabilities.push('previous');
        if ((!transport || transport.seek) && (now.duration ?? 0) > 0) capabilities.push('seek');
        if (now.volume !== undefined) capabilities.push('volume');
        if (now.muted !== undefined) capabilities.push('mute');
        if (now.canRepeat || now.repeat !== undefined) capabilities.push('repeat');
        if (now.canShuffle || now.shuffle !== undefined) capabilities.push('shuffle');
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
    async execute(command: MusicCommand, signal: AbortSignal, request?: ProviderCommandRequest) {
      if (signal.aborted) return 'cancelled';
      const send = async (action: Parameters<typeof port.command>[0], ratio?: number) => {
        if (signal.aborted) return 'cancelled';
        const cancel = () => { if (request) port.cancel?.(request.id); };
        signal.addEventListener('abort', cancel, { once: true });
        try { return await port.command(action, ratio, request); }
        finally { signal.removeEventListener('abort', cancel); }
      };
      const now = track();
      switch (command.kind) {
        case 'play': return request ? send('play') : now?.playing === true || send('toggle');
        // The page has a single transport button: pausing a service that is already
        // silent would start it, so an idle service answers without a press.
        case 'pause': return request ? send('pause') : now?.playing === true ? send('toggle') : true;
        case 'toggle': return send('toggle');
        case 'next': return send('next');
        case 'previous': return send('previous');
        case 'seek': {
          const duration = now?.duration ?? 0;
          if (!(duration > 0)) return false;
          return send('seek', clamp01(command.position / duration));
        }
        case 'volume': return send('volume', clamp01(command.level));
        case 'mute': return send('mute');
        case 'toggleShuffle': return send('shuffle');
        case 'cycleRepeat': return send('repeat');
        case 'toggleLike': return send('like');
        case 'toggleDislike': return send('dislike');
        case 'toggleFavorite': return send('favorite');
        default: return false;
      }
    },
    dispose() { /* the pane owns the guest */ },
  };
}

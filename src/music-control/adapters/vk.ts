import type { ProviderCommandRequest, ProviderCommandResult } from '../../shared/provider-command.js';
import type { VkSiteAction, VkSiteState } from '../../shared/vk-site.js';
import { featureSet } from '../adapter.js';
import type { MusicAdapter } from '../adapter.js';
import type { MusicCommand, MusicFeature, MusicSnapshot } from '../types.js';

export interface VkAdapterPort {
  state(): VkSiteState | undefined;
  /** The validated preload call the pane already uses; this adapter adds no new channel. */
  command(action: VkSiteAction, ratio?: number, request?: ProviderCommandRequest): Promise<boolean | ProviderCommandResult>;
  cancel?(requestId: string): void;
  /** True while the page is in front of the listener or still engaged, exactly as before. */
  controllable(): boolean;
}

/** VK renders all of these on a signed-in music page; the page narrows it per track. */
const DECLARED: readonly MusicFeature[] = [
  'play', 'pause', 'next', 'previous', 'seek', 'volume', 'mute', 'repeat', 'shuffle', 'like', 'dislike', 'favorite',
];

const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);

/**
 * VK Музыка. The adapter reads the snapshot the guest already publishes and maps neutral
 * commands onto the actions `VkSite` already accepts — the slider-driven seek, the heart,
 * the «в мою музыку» plus and the repeat cycle all stay where they are.
 */
export function createVkAdapter(port: VkAdapterPort): MusicAdapter {
  const snapshot = (): MusicSnapshot | undefined => {
    const state = port.state();
    const track = state?.track;
    if (!track) return undefined;
    const capabilities: MusicFeature[] = [];
    if (!port.controllable() || state?.phase !== 'ready') {
      // The page is open but out of reach (a closed pane, a reload): show the track,
      // offer nothing, so a press never looks like a service refusal.
    } else {
      if (track.toggle) capabilities.push('play', 'pause');
      if (track.previous) capabilities.push('previous');
      if (track.next) capabilities.push('next');
      if (track.timeline?.seek && (track.timeline.duration ?? 0) > 0) capabilities.push('seek');
      if (track.volume !== undefined) capabilities.push('volume');
      if (track.canMute) capabilities.push('mute');
      // VK redraws its switches between builds, so a switch Luma cannot read this poll
      // is still offered while the page is controllable — closing it would take away a
      // working button for a whole track. Only the library plus needs a real reading.
      capabilities.push('repeat', 'shuffle', 'like', 'dislike');
      if (track.favorite !== undefined) capabilities.push('favorite');
    }
    return {
      title: track.title, artist: track.artist, playing: track.playing,
      ...(track.timeline ? { position: track.timeline.position, duration: track.timeline.duration } : {}),
      ...(track.artwork ? { artwork: track.artwork } : {}),
      ...(track.volume !== undefined ? { volume: track.volume, muted: track.volume === 0 } : {}),
      ...(track.repeat !== undefined ? { repeat: track.repeat } : {}),
      ...(track.shuffle !== undefined ? { shuffle: track.shuffle } : {}),
      ...(track.liked !== undefined ? { liked: track.liked } : {}),
      ...(track.disliked !== undefined ? { disliked: track.disliked } : {}),
      ...(track.favorite !== undefined ? { favorite: track.favorite } : {}),
      capabilities,
    };
  };

  const timeline = () => port.state()?.track?.timeline;

  return {
    id: 'vk',
    declared: featureSet(DECLARED),
    snapshot,
    async execute(command: MusicCommand, signal: AbortSignal, request?: ProviderCommandRequest) {
      if (signal.aborted) return 'cancelled';
      const send = async (action: Parameters<typeof port.command>[0], ratio?: number) => {
        if (signal.aborted) return 'cancelled';
        const cancel = () => { if (request) port.cancel?.(request.id); };
        signal.addEventListener('abort', cancel, { once: true });
        try { return await port.command(action, ratio, request); }
        finally { signal.removeEventListener('abort', cancel); }
      };
      const track = port.state()?.track;
      switch (command.kind) {
        case 'play': return track?.playing === true || send('toggle');
        case 'pause': return send('pause');
        case 'toggle': return send('toggle');
        case 'next': return send('next');
        case 'previous': return send('previous');
        case 'seek': {
          const duration = timeline()?.duration ?? 0;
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
    dispose() { /* nothing is owned here: the pane owns the guest */ },
  };
}

import type { WebProbeResult } from './web-player.js';
import type { WebSiteAction } from '../src/shared/web-site.js';

type Snapshot = Pick<WebProbeResult, 'title' | 'titleLink' | 'artist' | 'playing' | 'position' | 'positionFromInputOnly' | 'duration' | 'volume' | 'muted'
  | 'liked' | 'disliked' | 'favorite' | 'shuffle' | 'repeat'>;
export const WEB_MARK: Partial<Record<WebSiteAction, 'liked' | 'disliked' | 'favorite' | 'shuffle' | 'repeat'>> = {
  like: 'liked', dislike: 'disliked', favorite: 'favorite', shuffle: 'shuffle', repeat: 'repeat',
};

export function sameWebTrack(before: Snapshot, after: Snapshot) {
  return !!before.title && before.title === after.title && before.artist === after.artist && before.titleLink === after.titleLink;
}

export function webCommandConfirmed(action: WebSiteAction, before: Snapshot, after: Snapshot, ratio?: number) {
  switch (action) {
    case 'play': return sameWebTrack(before, after) && after.playing === true;
    case 'pause': return after.playing === false;
    case 'toggle': return sameWebTrack(before, after) && before.playing !== after.playing;
    case 'next':
    case 'previous': return !!after.title && !sameWebTrack(before, after);
    case 'seek': return ratio !== undefined && sameWebTrack(before, after) && before.duration !== undefined &&
      after.position !== undefined && !after.positionFromInputOnly && Math.abs(after.position - ratio * before.duration) <= 2;
    case 'volume': return ratio !== undefined && after.volume !== undefined && Math.abs(after.volume - ratio) <= 0.02;
    case 'mute': return before.muted !== undefined && after.muted !== undefined && before.muted !== after.muted;
    default: {
      const field = WEB_MARK[action];
      return !!field && sameWebTrack(before, after) && before[field] !== undefined && after[field] !== undefined &&
        after[field] !== before[field];
    }
  }
}

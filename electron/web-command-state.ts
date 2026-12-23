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

function transportIdentity(a: Snapshot, b: Snapshot): 'same' | 'different' | 'unknown' {
  if (!a.title || !b.title) return 'unknown';
  if (a.titleLink && b.titleLink) {
    if (a.titleLink !== b.titleLink) return 'different';
    return a.title === b.title && a.artist === b.artist ? 'same' : 'unknown';
  }
  if (a.title !== b.title) return 'different';
  if (a.artist && b.artist && a.artist !== b.artist) return 'different';
  return sameWebTrack(a, b) && !!a.artist ? 'same' : 'unknown';
}

export function webCommandConfirmed(action: WebSiteAction, before: Snapshot, after: Snapshot, ratio?: number) {
  switch (action) {
    case 'play': return sameWebTrack(before, after) && after.playing === true;
    case 'pause': return after.playing === false;
    case 'toggle': return sameWebTrack(before, after) && before.playing !== after.playing;
    case 'next': return transportIdentity(before, after) === 'different';
    case 'previous': {
      const match = transportIdentity(before, after);
      return match === 'different' || (match === 'same' && !before.positionFromInputOnly && !after.positionFromInputOnly &&
        before.position !== undefined && before.position >= 5 && after.position !== undefined && after.position >= 0 && after.position <= 2 &&
        before.duration !== undefined && before.duration - before.position > 2);
    }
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

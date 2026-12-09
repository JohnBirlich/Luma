import { createWebAdapter } from './web.js';
import type { WebAdapterPort } from './web.js';
import type { MusicFeature } from '../types.js';

/**
 * Spotify answers with its own transport, its own progress bar, its own shuffle/repeat
 * and its own heart — which saves the track to the listener's library. It has no
 * separate «dislike» and no second «add to library» switch, so neither is declared:
 * pretending otherwise would put a button on screen that can only fail.
 */
export const SPOTIFY_FEATURES: readonly MusicFeature[] = [
  'play', 'pause', 'next', 'previous', 'seek', 'volume', 'mute', 'repeat', 'shuffle', 'like',
];

export const createSpotifyAdapter = (port: WebAdapterPort) => createWebAdapter('spotify', port, SPOTIFY_FEATURES);

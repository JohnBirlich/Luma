import { createWebAdapter } from './web.js';
import type { WebAdapterPort } from './web.js';
import type { MusicFeature } from '../types.js';

/**
 * Яндекс Музыка renders a heart, a «не нравится» thumb and a «+» that saves the track to
 * the collection: three different switches, so all three features are declared. Whether a
 * given page actually shows them is answered by the snapshot, not by this list.
 */
export const YANDEX_FEATURES: readonly MusicFeature[] = [
  'play', 'pause', 'next', 'previous', 'seek', 'volume', 'mute', 'repeat', 'shuffle', 'like', 'dislike', 'favorite',
];

export const createYandexAdapter = (port: WebAdapterPort) => createWebAdapter('yandex', port, YANDEX_FEATURES);

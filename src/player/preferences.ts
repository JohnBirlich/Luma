import { DISCORD_APP_ID, readDiscordPreferences } from '../shared/discord-presence';
import type { DiscordPreferences } from '../shared/discord-presence';
import { readSearchHistory } from '../shared/search-history';
import { readStationIds, STATION_IDS } from '../shared/radio';
import { readVkHistory } from '../shared/vk-history';
import type { VkHistoryEntry } from '../shared/vk-history';
import { readWebListens, rememberWebListen } from '../shared/web-site';
import type { WebListen } from '../shared/web-site';
import { readLumaPlaylists } from '../shared/luma-playlists';
import type { LumaPlaylist } from '../shared/luma-playlists';
import { readUiLanguage } from '../shared/ui-language';
import type { UiLanguage } from '../shared/ui-language';
import { readOnlineShelf, sessionCatalogId } from '../shared/online';
import type { OnlineTrack } from '../shared/online';
import { clamp, defaultEqualizer, readEqualizer } from '../shared/equalizer';
import type { EqualizerSettings } from '../shared/equalizer';
import type { QueueState, Repeat } from '../shared/queue';
import { defaultAppearance, defaultPlayback, readAppearance, readPlayback } from '../shared/customization';
import type { Appearance, PlaybackPreferences } from '../shared/customization';
import { defaultKaraokeStyle, readKaraokeStyle } from '../shared/karaoke-style';
import type { KaraokeStyle } from '../shared/karaoke-style';

import { defaultAudioQuality, readAudioQuality } from '../shared/audio-quality';
import type { AudioQuality } from '../shared/audio-quality';

export interface Preferences {
  volume: number;
  lastVolume: number;
  showDemos: boolean;
  uiLanguage: UiLanguage;
  nativeFloat: boolean;
  equalizer: EqualizerSettings;
  appearance: Appearance;
  playback: PlaybackPreferences;
  audioQuality: AudioQuality;
  autoLyrics: boolean;
  karaokeStyle: KaraokeStyle;
  autoCatalogSearch: boolean;
  searchHistory: string[];
  localFallback: boolean;
  discord: DiscordPreferences;
  exportLyrics: boolean;
  queue?: QueueState;
  resumeRepeat: Repeat;
  resumeShuffle: boolean;
  favorites: string[];
  disliked: string[];
  recent: string[];
  vkRecent: VkHistoryEntry[];
  /** Listens of the Яндекс Музыка and Spotify guests, newest first. */
  webRecent: WebListen[];
  /** The display name VK itself shows for the signed-in profile; empty until it is read. */
  vkAccount: string;
  stationIds: string[];
  playlists: LumaPlaylist[];
  onlineTracks: OnlineTrack[];
  onlineRefs: OnlineTrack[];
  /** Plain counters for the Statistics screen; they never leave the device. */
  stats: ListeningStats;
}

export interface ListeningStats {
  /** Tracks started from the local library. */
  localListens: number;
  /** Tracks started inside the VK guest. */
  vkListens: number;
  /** Tracks started in the Яндекс Музыка and Spotify guests. */
  yandexListens: number;
  spotifyListens: number;
  youtubeListens: number;
  soundcloudListens: number;
  appleListens: number;
  yandexSeconds: number;
  spotifySeconds: number;
  youtubeSeconds: number;
  soundcloudSeconds: number;
  appleSeconds: number;
  /** Recorded playback time across local and guest players. */
  seconds: number;
  /** ISO date of the first counted listen. */
  since: string;
}

export const emptyStats: ListeningStats = { localListens: 0, vkListens: 0, yandexListens: 0, spotifyListens: 0, youtubeListens: 0, soundcloudListens: 0, appleListens: 0, youtubeSeconds: 0, soundcloudSeconds: 0, appleSeconds: 0, yandexSeconds: 0, spotifySeconds: 0, seconds: 0, since: '' };
const readCount = (value: unknown, max: number) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.min(Math.floor(value), max) : 0;
const readSeconds = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.round(Math.min(value, 10_000_000_000) * 1_000) / 1_000 : 0;
export function readListeningStats(value: unknown): ListeningStats {
  if (!value || typeof value !== 'object') return { ...emptyStats };
  const data = value as Partial<ListeningStats>;
  const since = typeof data.since === 'string' && /^\d{4}-\d{2}-\d{2}/.test(data.since) ? data.since.slice(0, 24) : '';
  return {
    localListens: readCount(data.localListens, 10_000_000),
    vkListens: readCount(data.vkListens, 10_000_000),
    yandexListens: readCount(data.yandexListens, 10_000_000),
    spotifyListens: readCount(data.spotifyListens, 10_000_000),
    youtubeListens: readCount(data.youtubeListens, 10_000_000),
    soundcloudListens: readCount(data.soundcloudListens, 10_000_000),
    appleListens: readCount(data.appleListens, 10_000_000),
    yandexSeconds: readSeconds(data.yandexSeconds),
    spotifySeconds: readSeconds(data.spotifySeconds),
    youtubeSeconds: readSeconds(data.youtubeSeconds),
    soundcloudSeconds: readSeconds(data.soundcloudSeconds),
    appleSeconds: readSeconds(data.appleSeconds),
    seconds: readSeconds(data.seconds),
    since,
  };
}

const KEY = 'luma-player:v1';
export const RECENT_LIMIT = 60;
const defaults: Preferences = {
  volume: 0.75, lastVolume: 0.75, showDemos: true, uiLanguage: 'ru', nativeFloat: false, equalizer: defaultEqualizer, appearance: defaultAppearance,
  playback: defaultPlayback, audioQuality: defaultAudioQuality, autoLyrics: false, karaokeStyle: defaultKaraokeStyle, autoCatalogSearch: true, searchHistory: [], localFallback: false, discord: { clientId: DISCORD_APP_ID, enabled: true }, exportLyrics: false,
  resumeRepeat: 'off', resumeShuffle: false, favorites: [], disliked: [], recent: [], vkRecent: [], webRecent: [], vkAccount: '', stationIds: [], playlists: [], onlineTracks: [], onlineRefs: [],
  stats: emptyStats,
};
const persistentIds = (ids: readonly string[]) => ids.filter((id) => !sessionCatalogId(id));
const persistentShelf = (tracks: unknown) => readOnlineShelf(tracks).filter(({ id }) => !sessionCatalogId(id));
const readRepeat = (value: unknown): Repeat => value === 'all' || value === 'one' ? value : 'off';
const validIds = (ids: unknown): ids is string[] => Array.isArray(ids) && ids.every((id) => typeof id === 'string');
export function readFavorites(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 128 && !STATION_IDS.has(id) && !sessionCatalogId(id)))] : [];
}
export function rememberTrack(ids: string[], id: string): string[] {
  return ids[0] === id || STATION_IDS.has(id) || sessionCatalogId(id) ? ids : [id, ...ids.filter((item) => item !== id)].slice(0, RECENT_LIMIT);
}
const numeric = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) ? clamp(value, min, max) : fallback;

export function decodePreferences(value: string | null): Preferences {
  try {
    const data = JSON.parse(value ?? 'null') as Partial<Preferences> | null;
    if (!data || typeof data !== 'object') return defaults;
    const disliked = readFavorites(data.disliked);
    const excluded = new Set(disliked);
    const queue = data.queue;
    const playback = readPlayback(data.playback);
    const resumeRepeat = playback.rememberRepeat ? readRepeat(data.resumeRepeat ?? queue?.repeat) : 'off';
    const beforeShuffle = validIds(queue?.beforeShuffle) ? persistentIds(queue.beforeShuffle) : null;
    const resumeShuffle = playback.rememberShuffle && (data.resumeShuffle ?? Boolean(beforeShuffle)) === true;
    return {
      volume: numeric(data.volume, defaults.volume, 0, 1),
      lastVolume: numeric(data.lastVolume, defaults.lastVolume, 0.01, 1),
      showDemos: data.showDemos !== false,
      uiLanguage: readUiLanguage(data.uiLanguage),
      nativeFloat: data.nativeFloat === true,
      appearance: readAppearance(data.appearance),
      favorites: readFavorites(data.favorites).filter((id) => !excluded.has(id)), disliked,
      recent: readFavorites(data.recent).slice(0, RECENT_LIMIT),
      vkRecent: readVkHistory(data.vkRecent),
      webRecent: readWebListens(data.webRecent),
      vkAccount: typeof data.vkAccount === 'string' ? data.vkAccount.slice(0, 60).replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim() : '',
      stats: readListeningStats(data.stats),
      stationIds: readStationIds(data.stationIds),
      playlists: readLumaPlaylists(data.playlists),
      onlineTracks: persistentShelf(data.onlineTracks),
      onlineRefs: persistentShelf(data.onlineRefs),
      playback,
      audioQuality: readAudioQuality(data.audioQuality),
      autoLyrics: data.autoLyrics === true,
      karaokeStyle: readKaraokeStyle(data.karaokeStyle),
      autoCatalogSearch: data.autoCatalogSearch !== false,
      searchHistory: readSearchHistory(data.searchHistory),
      localFallback: data.localFallback === true,
      discord: readDiscordPreferences(data.discord),
      exportLyrics: data.exportLyrics === true,
      resumeRepeat, resumeShuffle,
      equalizer: readEqualizer(data.equalizer),
      queue: playback.rememberQueue && queue && validIds(queue.order) ? {
        order: !resumeShuffle && beforeShuffle ? beforeShuffle : persistentIds(queue.order),
        currentId: typeof queue.currentId === 'string' && !sessionCatalogId(queue.currentId) ? queue.currentId : null,
        beforeShuffle: resumeShuffle ? beforeShuffle : null,
        repeat: resumeRepeat,
      } : undefined,
    };
  } catch { return defaults; }
}

export function readPreferences(): Preferences {
  try { return decodePreferences(localStorage.getItem(KEY)); } catch { return defaults; }
}

export function activeOnlineRefs({ onlineTracks, onlineRefs, recent, favorites, queue, playlists }: Preferences) {
  const keep = new Set([...recent, ...favorites, ...(queue?.order ?? []), ...playlists.flatMap(({ trackIds }) => trackIds)]);
  const saved = new Set(onlineTracks.map(({ id }) => id));
  return onlineRefs.filter(({ id }) => keep.has(id) && !saved.has(id));
}

export function encodePreferences(preferences: Preferences, current: QueueState) {
  const { rememberQueue, rememberShuffle, rememberRepeat } = preferences.playback;
  const resumeRepeat = rememberRepeat ? current.repeat : 'off';
  const resumeShuffle = rememberShuffle && current.beforeShuffle !== null;
  const queue = rememberQueue ? {
    order: persistentIds(resumeShuffle ? current.order : current.beforeShuffle ?? current.order),
    currentId: sessionCatalogId(current.currentId) ? null : current.currentId,
    beforeShuffle: resumeShuffle && current.beforeShuffle ? persistentIds(current.beforeShuffle) : null, repeat: resumeRepeat,
  } : undefined;
  const stored = { ...preferences, resumeRepeat, resumeShuffle, queue };
  // Session-only streams never enter the persisted queue, links, history or playlists.
  return JSON.stringify({ ...stored,
    favorites: persistentIds(stored.favorites), disliked: persistentIds(stored.disliked), recent: persistentIds(stored.recent), vkRecent: readVkHistory(stored.vkRecent),
    webRecent: readWebListens(stored.webRecent), vkAccount: stored.vkAccount,
    playlists: readLumaPlaylists(stored.playlists), onlineTracks: stored.onlineTracks.filter(({ id }) => !sessionCatalogId(id)),
    onlineRefs: activeOnlineRefs(stored).filter(({ id }) => !sessionCatalogId(id)),
  });
}

export function listeningHistorySize(data: Pick<Preferences, 'recent' | 'vkRecent' | 'webRecent'>) {
  return data.recent.length + data.vkRecent.length + data.webRecent.length;
}

export function clearListeningHistory(data: Preferences): Preferences {
  return { ...data, recent: [], vkRecent: [], webRecent: [] };
}

export function savePreferences(preferences: Preferences, queue: QueueState) {
  try { localStorage.setItem(KEY, encodePreferences(preferences, queue)); return true; }
  catch { return false; }
}

/** An explicit save is successful only after the same atomic storage write used by the app. */
export function commitPlaylistChanges(profile: Preferences, queue: QueueState, patch: Pick<Preferences, 'playlists' | 'onlineRefs'>,
  apply: (patch: Pick<Preferences, 'playlists' | 'onlineRefs'>) => void): 'saved' | 'storage-error' {
  if (!savePreferences({ ...profile, ...patch }, queue)) return 'storage-error';
  apply(patch);
  return 'saved';
}

/** Keep all recording references needed by the replacement queue and existing profile. */
export function catalogQueueRefs(preferences: Preferences, queue: QueueState, tracks: readonly OnlineTrack[]) {
  const refs = activeOnlineRefs({ ...preferences, queue });
  const known = new Set([...preferences.onlineTracks, ...refs].map(({ id }) => id));
  for (const track of tracks) {
    if (known.has(track.id)) continue;
    refs.push(track);
    known.add(track.id);
  }
  return refs;
}

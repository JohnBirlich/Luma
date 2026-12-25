import type { ProviderCommandRequest, ProviderCommandResult } from './provider-command.js';
import type { DownloadResult, InstallResult, ReleaseHistoryEntry, UpdateDownloadState, UpdateReport } from './release-updates.js';
import type { DiscordStatus, DiscordTrack } from './discord-presence.js';
import type { SharedPlaylist } from './playlist-share.js';
import type { FloatStart } from './float-output.js';
import type { UiLanguage } from './ui-language.js';
import { formatCount } from './customization.js';
import { readIsrc } from './recording-match.js';
import type { AudioFormat } from './audio-quality.js';
import type { AppInfo } from './app-info.js';
import type { LabSettings } from './labs.js';
import type { DiagnosticsBridge } from './diagnostics.js';
import { embeddedArtworkMime, MAX_COVER_FILE } from './artwork.js';
import { cleanTrackText, musicSearchKey, readTrackTag } from './russian.js';
import type { DesktopCatalogSource, Mp3ExportResult, OnlineCreditData, OnlineTrack } from './online.js';
import type { StreamCacheInfo } from './stream-cache.js';
import type { LastFmStatus, ListeningEvent } from './lastfm.js';
import type { Lyrics, LyricsQuery } from './lyrics.js';
import type { Fingerprint, MetadataCandidate } from './recognition.js';
import type { MusicBrainzQuery } from './musicbrainz.js';
import type { CredentialService, MusicServiceStatus } from './music-services.js';
import type { GeniusAnnotation, GeniusSong } from './genius.js';
import type { OpenwhydDraft } from './openwhyd.js';
import type { RadioBrowserQuery, RadioBrowserStation } from './radio-browser.js';

import type { CatalogReply } from './catalog-reply.js';
import type { VkBounds, VkCollection, VkHistoryFeedback, VkHistoryFeedbackResult, VkSiteAction, VkSiteState } from './vk-site.js';
import type { WebBounds, WebSiteAction, WebSiteId, WebSiteState } from './web-site.js';

export const AUDIO_MIMES = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  webm: 'audio/webm',
} as const;

export const AUDIO_EXTENSIONS = Object.keys(AUDIO_MIMES);
export const AUDIO_ACCEPT = AUDIO_EXTENSIONS.map((extension) => `.${extension}`).join(',');

/** Presentation data can describe playback owned by another page, with no playable URL. */
export interface TrackDisplay {
  id: string;
  title: string;
  artist: string;
  album: string;
  artworkUrl?: string;
  fallbackArtworkUrl?: string;
  artworkFit?: 'contain';
  backdropUrl?: string;
  color?: string;
  demo?: boolean;
  online?: OnlineCreditData;
}

export interface Track extends TrackDisplay {
  duration: number;
  genres?: string[];
  isrc?: string;
  format?: AudioFormat;
  embeddedLyrics?: string;
  /** Local basename, used for matching an imported playlist. Never a readable path. */
  fileName?: string;
  audioUrl: string;
}

export type PlayingTrack = Track | (TrackDisplay & { source: 'vk' | 'web'; sourceName?: string; link?: string });

export interface ImportResult {
  tracks: Track[];
  added: string[];
  duplicates: number;
  failures: { name: string; message: string }[];
  temporary?: boolean;
  cancelled?: boolean;
}

export interface DesktopBridge {
  edgeMedia?: import('./edge-media.js').EdgeMediaBridge;
  setUiLanguage(value: UiLanguage): Promise<void>;
  getAppInfo(): Promise<AppInfo>;
  openReleases(): Promise<void>;
  /** A real reachability probe, not the browser's cached online flag. */
  probeNetwork(): Promise<boolean>;
  /** Main-process settings that must be known before the window exists. */
  labs: {
    read(): Promise<LabSettings>;
    update(patch: Partial<LabSettings> | { proxy?: Partial<LabSettings['proxy']> }): Promise<LabSettings>;
  };
  updates: {
    check(): Promise<UpdateReport>;
    install(version: string): Promise<InstallResult>;
    download(version: string): Promise<DownloadResult>;
    downloadState(): Promise<UpdateDownloadState>;
    cancelDownload(): Promise<boolean>;
    history(): Promise<ReleaseHistoryEntry[]>;
    revealDownload(): Promise<boolean>;
    onDownloadState(callback: (state: UpdateDownloadState) => void): () => void;
  };
  searchCommunity(id: number, query: string, source: DesktopCatalogSource): Promise<CatalogReply>;
  cancelCatalogSearch(id: number): Promise<void>;
  openOnlineLink(url: string): Promise<void>;
  getTracks(): Promise<Track[]>;
  getAudioFormat(id: string): Promise<AudioFormat | null>;
  chooseTracks(): Promise<ImportResult>;
  importDroppedFiles(files: File[]): Promise<ImportResult>;
  removeTrack(id: string): Promise<Track[]>;
  saveSharedPlaylist(share: SharedPlaylist): Promise<boolean>;
  /** «Поделиться» a local file: a plain copy of it, saved where the user asks. */
  saveTrackCopy(id: string): Promise<boolean>;
  discord: {
    status(): Promise<DiscordStatus>;
    update(clientId: string, track: DiscordTrack | null): void;
    onChange(callback: (status: DiscordStatus) => void): () => void;
  };
  musicLinks: {
    take(): Promise<string | undefined>;
    onAvailable(callback: () => void): () => void;
    openBrowser(url: string): Promise<void>;
    copy(url: string): Promise<void>;
  };
  vkSite: {
    open(id: number, url: string, bounds: VkBounds | null): Promise<void>;
    layout(id: number, bounds: VkBounds | null, foreground: boolean, serial: number): Promise<void>;
    close(id: number): Promise<void>;
    command(id: number, action: VkSiteAction, fraction?: number): Promise<boolean>;
    commandTracked(id: number, action: VkSiteAction, fraction: number | undefined, request: ProviderCommandRequest): Promise<ProviderCommandResult>;
    cancelCommand(id: number, requestId: string): Promise<void>;
    collection(id: number, kind: VkCollection, name?: string): Promise<boolean>;
    playTrack(id: number, url: string): Promise<boolean>;
    setHistoryFeedback(id: number, trackId: string, action: VkHistoryFeedback): Promise<VkHistoryFeedbackResult>;
    album(id: number): Promise<boolean>;
    /** The opaque cover key of a saved VK listen, read from its own track page. */
    cover(link: string): Promise<string | undefined>;
    reset(id: number): Promise<boolean>;
    onState(callback: (id: number, state: VkSiteState) => void): () => void;
  };
  /** Яндекс Музыка and the Spotify web player as Luma's own guest players. */
  webSite: {
    open(id: number, site: WebSiteId, url: string, bounds: WebBounds | null): Promise<boolean>;
    layout(id: number, bounds: WebBounds | null, foreground: boolean): Promise<boolean>;
    close(id: number): Promise<boolean>;
    command(id: number, action: WebSiteAction, fraction?: number): Promise<boolean>;
    commandTracked(id: number, action: WebSiteAction, fraction: number | undefined, request: ProviderCommandRequest): Promise<ProviderCommandResult>;
    cancelCommand(id: number, requestId: string): Promise<void>;
    /** Silences every open web guest, used when Luma's own playback takes over. */
    pause(): Promise<boolean>;
    repost?(id: number, link: string, ru: boolean): Promise<boolean | 'cancelled'>;
    shareLink(id: number): Promise<string | undefined>;
    reset(id: number): Promise<boolean>;
    onState(callback: (id: number, state: WebSiteState) => void): () => void;
  };
  lyrics: {
    lookup(query: LyricsQuery, refresh?: boolean): Promise<Lyrics | null>;
    lookupPlain(query: Pick<LyricsQuery, 'title' | 'artist'>): Promise<Lyrics | null>;
    /** lrc.red is keyed by ISRC and asks for a visible credit next to its text. */
    lookupLrcRed(query: LyricsQuery): Promise<Lyrics | null>;
    /** NetEase Cloud Music supplies line and word timing plus community translations. */
    lookupNetease(query: LyricsQuery): Promise<Lyrics | null>;
    local(id: string): Promise<Lyrics | null>;
    openEdition(url: string): Promise<void>;
  };
  exportMp3(track: OnlineTrack, saveLyrics: boolean): Promise<Mp3ExportResult>;
  recognition: {
    search(query: string, locale: string): Promise<MetadataCandidate[]>;
    searchAudioDb(query: { title: string; artist: string }): Promise<MetadataCandidate[]>;
    searchMusicBrainz(query: MusicBrainzQuery): Promise<MetadataCandidate[]>;
    hasAcoustid(): Promise<boolean>;
    identify(fingerprint: Fingerprint): Promise<MetadataCandidate[]>;
    openSource(url: string): Promise<void>;
  };
  floatOutput: {
    available(): Promise<boolean>;
    start(rate: number): Promise<FloatStart>;
    stop(): Promise<void>;
    write(stereo: ArrayBuffer): void;
    onLost(callback: () => void): () => void;
  };
  streamCache: {
    url(track: Track): Promise<string | null>;
    save(track: OnlineTrack): Promise<boolean>;
    info(): Promise<StreamCacheInfo>;
    clear(): Promise<StreamCacheInfo>;
  };
  lastfm: {
    status(): Promise<LastFmStatus>;
    configure(key: string, secret: string): Promise<LastFmStatus>;
    forgetCredentials(): Promise<LastFmStatus>;
    begin(): Promise<LastFmStatus>;
    finish(): Promise<LastFmStatus>;
    enable(enabled: boolean): Promise<LastFmStatus>;
    disconnect(): Promise<LastFmStatus>;
    record(event: ListeningEvent): void;
    onChange(callback: (status: LastFmStatus) => void): () => void;
  };
  musicServices: {
    status(service: CredentialService): Promise<MusicServiceStatus>;
    configure(service: CredentialService, value: string): Promise<MusicServiceStatus>;
    remove(service: CredentialService): Promise<MusicServiceStatus>;
    enableListens(enabled: boolean): Promise<MusicServiceStatus>;
    recordLocalListen(id: string, event: ListeningEvent): void;
    searchJamendo(id: number, query: string): Promise<CatalogReply>;
    searchGenius(query: string): Promise<GeniusSong[]>;
    geniusAnnotations(id: number): Promise<GeniusAnnotation[]>;
    onChange(callback: (service: CredentialService, status: MusicServiceStatus) => void): () => void;
  };
  radioBrowser: {
    search(query: RadioBrowserQuery): Promise<RadioBrowserStation[]>;
    click(id: string): Promise<void>;
  };
  importOpenwhyd(url: string): Promise<OpenwhydDraft>;
  diagnostics: DiagnosticsBridge;
  window: {
    minimize(): void;
    toggleMaximize(): void;
    close(): void;
    isMaximized(): Promise<boolean>;
    setFullscreen(fullscreen: boolean): Promise<void>;
    setWidget(enabled: boolean, acrylic?: boolean): Promise<boolean>;
    onGlassMotion(callback: (dx: number, dy: number) => void): () => void;
    onWidgetShortcut(callback: () => void): () => void;
    onResume(callback: () => void): () => void;
    onFullscreen(callback: (fullscreen: boolean) => void): () => void;
    onMaximized(callback: (maximized: boolean) => void): () => void;
  };
}

export function audioMime(name: string): string | undefined {
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  return name.includes('.') && Object.hasOwn(AUDIO_MIMES, extension)
    ? AUDIO_MIMES[extension as keyof typeof AUDIO_MIMES]
    : undefined;
}

export function emptyImport(tracks: Track[]): ImportResult {
  return { tracks, added: [], duplicates: 0, failures: [] };
}

/** Keep actual tags only; do not infer genres from filenames or artist names. */
export function readGenres(input: unknown, clean: (value: string) => string = cleanTrackText): string[] | undefined {
  if (!Array.isArray(input)) return;
  const names = new Map<string, string>();
  for (const value of input.slice(0, 12)) {
    if (typeof value !== 'string') continue;
    const name = clean(value).slice(0, 64);
    const key = musicSearchKey(name);
    if (key && !names.has(key)) names.set(key, name);
  }
  return names.size ? [...names.values()] : undefined;
}

export function trackInfo(
  filename: string,
  tags?: { title?: string; artist?: string; albumartist?: string; album?: string; genre?: string[]; isrc?: string[] | string },
  duration?: number,
): Pick<Track, 'title' | 'artist' | 'album' | 'duration' | 'genres' | 'isrc'> {
  const genres = readGenres(tags?.genre, readTrackTag);
  const isrc = readIsrc(tags?.isrc);
  return {
    ...(genres && { genres }), ...(isrc && { isrc }),
    title: readTrackTag(tags?.title) || cleanTrackText(filename.replace(/\.[^.]+$/, '')) || cleanTrackText(filename) || 'Без названия',
    artist: readTrackTag(tags?.artist) || readTrackTag(tags?.albumartist) || 'Неизвестный исполнитель',
    album: readTrackTag(tags?.album) || 'Без альбома',
    duration: duration !== undefined && Number.isFinite(duration) && duration > 0 ? duration : 0,
  };
}

const IMAGE_EXTENSIONS = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif',
} as const;

/** A tag's declared MIME is unreliable. Use a supported image by signature, preferably the front cover. */
export function usableArtwork<T extends { format: string; data: Uint8Array; type?: string }>(pictures?: T[]) {
  const candidates = pictures?.flatMap((image) => {
    if (image.data.length > MAX_COVER_FILE) return [];
    const mime = embeddedArtworkMime(image.data);
    return mime ? [{ image, mime, extension: IMAGE_EXTENSIONS[mime] }] : [];
  });
  return candidates?.find(({ image }) => image.type?.toLowerCase() === 'cover (front)') ?? candidates?.[0];
}

export function formatTime(seconds: number): string {
  const total = Number.isFinite(seconds) ? Math.floor(Math.max(0, seconds)) : 0;
  const minutes = Math.floor(total / 60);
  const remainder = String(total % 60).padStart(2, '0');
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${remainder}`
    : `${minutes}:${remainder}`;
}

export function trackCount(count: number, full = true, language: UiLanguage = 'ru'): string {
  if (language === 'en') return `${formatCount(count, full, language)} ${count === 1 ? 'track' : 'tracks'}`;
  const lastTwo = count % 100;
  const last = count % 10;
  const many = (!full && count >= 1000) || (lastTwo >= 11 && lastTwo <= 14);
  return `${formatCount(count, full)} ${many ? 'треков' : last === 1 ? 'трек' : last >= 2 && last <= 4 ? 'трека' : 'треков'}`;
}

import { readMusicLink } from './music-links.js';

/**
 * A guest web player for the services Luma cannot stream on its own: Яндекс Музыка and
 * the Spotify web player. Luma mirrors what the page itself reports (Media Session and
 * its own <audio> element) and presses the page's media keys. It never reads
 * credentials, page scripts or media addresses.
 */

export const WEB_SITES = ['yandex', 'spotify', 'youtube', 'soundcloud', 'apple'] as const;
export type WebSiteId = typeof WEB_SITES[number];

export const readWebSite = (value: unknown): WebSiteId | undefined =>
  typeof value === 'string' && (WEB_SITES as readonly string[]).includes(value) ? value as WebSiteId : undefined;

export interface WebSiteConfig {
  /** Shown in the panel and in the tab row. */
  label: string;
  /** A separate Chromium profile per service; never shared with the system browser. */
  partition: string;
  home: string;
  /** Hosts the guest may show: the player itself, its sign-in pages and its artwork. */
  hosts: readonly string[];
  /** Music documents eligible for player instrumentation. */
  player: readonly string[];
  /** Hosts that only appear while the site asks someone to sign in. */
  auth: readonly string[];
  /** Hosts allowed to serve the cover Luma mirrors into its own player. */
  artwork: readonly string[];
  /** The site's own sign-in page, opened from Luma's panel bar. */
  login: string;
}

export const WEB_SITE_CONFIG: Record<WebSiteId, WebSiteConfig> = {
  youtube: {
    label: 'YouTube Music', partition: 'persist:luma-youtube-site',
    home: 'https://music.youtube.com/', login: 'https://music.youtube.com/',
    hosts: ['music.youtube.com', 'accounts.google.com', 'consent.youtube.com', 'consent.google.com'],
    player: ['music.youtube.com'], auth: ['accounts.google.com', 'consent.youtube.com', 'consent.google.com'],
    artwork: ['lh3.googleusercontent.com', 'lh3.ggpht.com', 'i.ytimg.com', 'i1.ytimg.com'],
  },
  soundcloud: {
    label: 'SoundCloud', partition: 'persist:luma-soundcloud-site',
    home: 'https://soundcloud.com/', login: 'https://soundcloud.com/',
    hosts: ['soundcloud.com', 'secure.soundcloud.com', 'accounts.soundcloud.com'],
    player: ['soundcloud.com'], auth: ['secure.soundcloud.com', 'accounts.soundcloud.com'],
    artwork: ['i1.sndcdn.com', 'i2.sndcdn.com'],
  },
  apple: {
    label: 'Apple Music', partition: 'persist:luma-apple-site',
    home: 'https://music.apple.com/', login: 'https://music.apple.com/',
    hosts: ['music.apple.com', 'idmsa.apple.com', 'account.apple.com', 'appleid.apple.com'],
    player: ['music.apple.com'], auth: ['idmsa.apple.com', 'account.apple.com', 'appleid.apple.com'],
    artwork: ['is1-ssl.mzstatic.com', 'is2-ssl.mzstatic.com', 'is3-ssl.mzstatic.com', 'is4-ssl.mzstatic.com', 'is5-ssl.mzstatic.com'],
  },
  yandex: {
    label: 'Яндекс Музыка',
    partition: 'persist:luma-yandex-site',
    home: 'https://music.yandex.ru/',
    hosts: ['music.yandex.ru', 'music.yandex.com', 'yandex.ru', 'passport.yandex.ru', 'passport.yandex.com', 'oauth.yandex.ru'],
    player: ['music.yandex.ru', 'music.yandex.com'],
    auth: ['passport.yandex.ru', 'passport.yandex.com', 'oauth.yandex.ru'],
    artwork: ['avatars.yandex.net', 'music.yandex.ru', 'music.yandex.com'],
    login: 'https://passport.yandex.ru/auth?retpath=https%3A%2F%2Fmusic.yandex.ru%2F',
  },
  spotify: {
    label: 'Spotify',
    partition: 'persist:luma-spotify-site',
    home: 'https://open.spotify.com/',
    hosts: ['open.spotify.com', 'accounts.spotify.com'],
    player: ['open.spotify.com'],
    auth: ['accounts.spotify.com'],
    artwork: ['i.scdn.co'],
    login: 'https://accounts.spotify.com/login?continue=https%3A%2F%2Fopen.spotify.com%2F',
  },
};

export interface WebNowPlaying {
  title: string;
  artist: string;
  playing: boolean;
  /** The service's own page of this track; copied when the user shares the listen. */
  link?: string;
  /** Seconds into the track and its length, when the page exposes an <audio> element. */
  position?: number;
  duration?: number;
  /** Marks the service itself renders; a field is present only when the site offers it. */
  liked?: boolean;
  disliked?: boolean;
  /** Saved to the service's own library (Spotify's heart, Я.Музыка's «+»). */
  favorite?: boolean;
  shuffle?: boolean;
  canShuffle?: boolean;
  canRepeat?: boolean;
  /** Which transport controls were actually found on this player document. */
  transport?: { toggle: boolean; previous: boolean; next: boolean; seek: boolean };
  repeat?: 'off' | 'one' | 'all';
  /** The service's own loudness and mute flag, when the page exposes one. */
  volume?: number;
  muted?: boolean;
}

/** A successful host-side reading of the actual web player, not a renderer timer. */
export interface WebPlaybackSample {
  guest: number;
  at: number;
  audible: boolean;
}

export interface WebSiteState {
  queue?: string[];
  video?: boolean;
  /** The address bar's host, so the panel can say where the guest is. */
  host: string;
  phase: 'loading' | 'ready' | 'failed' | 'closed';
  back: boolean;
  signIn: boolean;
  track?: WebNowPlaying;
  /** When the player was actually observed, not when the host re-sent page chrome. */
  playbackReadAt?: number;
  /** Transport can be observed before the service publishes a track title. */
  playbackPlaying?: boolean;
  /** Whether the observed guest can actually be paused without guessing. */
  playbackCanPause?: boolean;
  sample?: WebPlaybackSample;
  /** Ephemeral image address from Luma's own protocol; no site URL reaches the renderer. */
  cover?: string;
  /** Short technical reason of the last failed load (a Chromium code and its wording). */
  error?: string;
  /** The page loaded, but no player bar answers: a changed layout or a signed-out session. */
  warn?: WebSiteWarning;
  resetFailed?: boolean;
  /** Spotify explicitly selected its App/Install page instead of the web player. */
  appHandoff?: boolean;
  /** This guest has already tried the public web address for the same Spotify item. */
  appHandoffRetryUsed?: boolean;
  /** The retried Spotify page loaded, but playback has not started yet. */
  spotifyWebRetryAwaitingPlayback?: boolean;
  /** True only when the runtime explicitly rejects Widevine audio support. */
  spotifyProtectedAudioUnavailable?: boolean;
}

export type WebSiteWarning = 'player-missing';

/** How many empty readings, over how long, mean "the service no longer renders its player". */
export const PLAYER_SILENCE_READS = 4;
export const PLAYER_SILENCE_MS = 12_000;

export interface PlayerWatch { silent: number; since?: number }

/**
 * Counts consecutive probes that found no player and says when the page looks broken.
 *
 * One empty reading is normal: a reload, a track change, a pane that just became visible. The
 * warning therefore needs **both** conditions — at least {@link PLAYER_SILENCE_READS} empty
 * readings in a row **and** at least {@link PLAYER_SILENCE_MS} since the first of them. Four
 * readings a second apart are a slow page, not a redesign; three readings spread over a minute
 * are a paused page, not a redesign either.
 *
 * The answer is derived from the counter, not latched: while the page keeps answering nothing
 * the function keeps returning the same `warn`, and the caller publishes a state change only
 * when the value differs from what the pane already shows, so the user sees one message.
 *
 * A `found` reading clears the counter (and its start time); `'reload'` does the same, because
 * a page that is loading again has not been given a chance to render yet. `undefined` — the
 * probe did not answer at all, for example because it timed out — changes nothing: a timeout is
 * not evidence that the player is gone.
 */
export function nextPlayerWarning(watch: PlayerWatch, probe: { found: boolean } | 'reload' | undefined,
  now: number): { watch: PlayerWatch; warn?: WebSiteWarning } {
  if (probe === undefined) return { watch, ...(watch.silent >= PLAYER_SILENCE_READS && watch.since !== undefined && now - watch.since >= PLAYER_SILENCE_MS
    ? { warn: 'player-missing' as const } : {}) };
  if (probe === 'reload' || probe.found) return { watch: { silent: 0 } };
  const since = watch.since ?? now;
  const next = { silent: watch.silent + 1, since };
  return { watch: next, ...(next.silent >= PLAYER_SILENCE_READS && now - since >= PLAYER_SILENCE_MS ? { warn: 'player-missing' as const } : {}) };
}

export const WEB_TRANSPORT = ['previous', 'toggle', 'next'] as const;
export type WebTransport = typeof WEB_TRANSPORT[number];
/** The switches a service may render; each site reports only the ones it has. */
export const WEB_SWITCHES = ['like', 'dislike', 'favorite', 'shuffle', 'repeat'] as const;
export type WebSwitch = typeof WEB_SWITCHES[number];
const WEB_ACTIONS: readonly string[] = [...WEB_TRANSPORT, ...WEB_SWITCHES, 'play', 'pause', 'seek', 'volume', 'mute', 'back', 'reload', 'home', 'login', 'browser', 'retry-web'];
export type WebSiteAction = WebTransport | WebSwitch | 'play' | 'pause' | 'seek' | 'volume' | 'mute' | 'back' | 'reload' | 'home' | 'login' | 'browser' | 'retry-web';
export const readWebAction = (value: unknown): WebSiteAction | undefined =>
  typeof value === 'string' && WEB_ACTIONS.includes(value) ? value as WebSiteAction : undefined;

export interface WebBounds { video?: boolean; x: number; y: number; width: number; height: number }

/**
 * The renderer reports CSS pixels, while a native view is placed in window pixels: the
 * window's own zoom factor is applied here, exactly like the VK guest does. Without it
 * the site keeps laying itself out for a viewport that is not the one on screen.
 */
export function readWebBounds(value: unknown, zoom = 1): WebBounds | null | undefined {
  if (value === null) return null;
  if (!value || typeof value !== 'object') return undefined;
  const box = value as Partial<WebBounds>;
  const numbers = [box.x, box.y, box.width, box.height];
  if (!numbers.every((part) => typeof part === 'number' && Number.isFinite(part))) return undefined;
  const factor = Number.isFinite(zoom) && zoom > 0.2 && zoom < 5 ? zoom : 1;
  const [x, y, width, height] = numbers as number[];
  if (width < 120 || height < 80 || width > 8192 || height > 8192) return null;
  const left = Math.round(x * factor), top = Math.round(y * factor);
  return { x: Math.max(0, left), y: Math.max(0, top), width: Math.max(1, Math.round(width * factor)), height: Math.max(1, Math.round(height * factor)) };
}

/**
 * One short line for a failed pane: the Chromium code and its own wording, with the
 * address the browser appends removed. It is shown as a technical hint, never as text a
 * listener has to read to use the player.
 */
export function readWebFailure(code: unknown, description: unknown) {
  const words = typeof description === 'string' ? description : '';
  const text = words
    .replace(/\bloading\s+\S+.*$/iu, '')
    .replace(/\(-?\d+\)\s*/gu, ' ')
    .replace(/^\(?-?\d+\)?\s*/u, '')
    .replace(/[^\p{L}\p{N} ._:+-]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 120);
  const number = typeof code === 'number' && Number.isFinite(code) ? String(code) : '';
  return [number, text].filter(Boolean).join(' ') || 'load failed';
}

const text = (value: unknown, limit = 160) => typeof value === 'string'
  ? value.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, limit)
  : '';

/** The guest reports its own state; only these fields survive, all bounded strings. */
export function readWebNowPlaying(value: unknown): WebNowPlaying | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const data = value as Record<string, unknown>;
  const title = text(data.title);
  if (!title) return undefined;
  const seconds = (input: unknown) => typeof input === 'number' && Number.isFinite(input) && input >= 0 && input < 24 * 3600
    ? Math.round(input * 10) / 10 : undefined;
  const position = seconds(data.position), duration = seconds(data.duration);
  const link = WEB_SITES.map(site => webTrackLink(site, data.link)).find(Boolean);
  const mark = (input: unknown) => typeof input === 'boolean' ? input : undefined;
  const repeat: 'off' | 'one' | 'all' | undefined = data.repeat === 'off' || data.repeat === 'one' || data.repeat === 'all' ? data.repeat : undefined;
  const volume = typeof data.volume === 'number' && Number.isFinite(data.volume) && data.volume >= 0 && data.volume <= 1
    ? Math.round(data.volume * 100) / 100 : undefined;
  const flags = {
    ...(mark(data.liked) === undefined ? {} : { liked: mark(data.liked) }),
    ...(mark(data.disliked) === undefined ? {} : { disliked: mark(data.disliked) }),
    ...(mark(data.favorite) === undefined ? {} : { favorite: mark(data.favorite) }),
    ...(mark(data.shuffle) === undefined ? {} : { shuffle: mark(data.shuffle) }),
    ...(repeat ? { repeat } : {}),
    ...(volume === undefined ? {} : { volume }),
    ...(typeof data.muted === 'boolean' ? { muted: data.muted } : {}),
  };
  // A track with no mark of its own keeps the fields out, so the dock only offers a
  // switch the service actually renders for the track that is playing.
  return {
    title,
    artist: text(data.artist, 120),
    playing: data.playing === true,
    ...(link ? { link } : {}),
    ...(position === undefined ? {} : { position }),
    ...(duration && duration > 0 ? { duration } : {}),
    ...flags,
  };
}

/** Canonical track-only HTTPS link; navigation/sign-in URLs and trackers never reach share. */
export function webTrackLink(site: WebSiteId, value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 512 || /[\\\p{Cc}\p{Cf}\s]/u.test(value)) return;
  let url: URL;
  try { url = new URL(value); } catch { return; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return;
  if (site === 'youtube' && ['music.youtube.com','www.youtube.com'].includes(url.hostname) && url.pathname === '/watch') {
    const id = url.searchParams.get('v');
    if (id && /^[\w-]{11}$/.test(id)) return 'https://music.youtube.com/watch?v=' + id;
  }
  if (site === 'soundcloud' && url.hostname === 'soundcloud.com'
    && /^\/[\w-]+\/[\w-]+\/?$/.test(url.pathname)
    && !/^\/(?:you|discover|settings|search|stream|login|oauth|connect|upload|pages|stations|charts|auth|messages)\//i.test(url.pathname)
    && !/\/(?:sets|likes|reposts|tracks|albums|followers|following)\/?$/i.test(url.pathname)) return url.origin + url.pathname.replace(/\/$/, '');
  if (site === 'apple' && url.hostname === 'music.apple.com') {
    if (/^\/[a-z]{2}\/song\/[^/]+\/\d+$/.test(url.pathname)) return url.origin + url.pathname;
    const id = url.searchParams.get('i');
    if (/^\/[a-z]{2}\/album\/[^/]+\/\d+$/.test(url.pathname) && id && /^\d+$/.test(id)) return url.origin + url.pathname + '?i=' + id;
  }
  if (site === 'spotify') {
    if (url.hostname !== 'open.spotify.com') return;
    const id = /^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?track\/([a-z\d]{22})\/?$/iu.exec(url.pathname)?.[1];
    if (id) return `https://open.spotify.com/track/${id}`;
  } else if (site === 'yandex' && ['music.yandex.ru', 'music.yandex.com'].includes(url.hostname)) {
    if (/^\/album\/[1-9]\d{0,14}\/track\/[1-9]\d{0,14}\/?$/u.test(url.pathname)) {
      return url.origin + url.pathname.replace(/\/$/u, '');
    }
  }
}

/** Parsed guest navigation allowlist. Same-origin fragments are valid while browsing. */
export function webGuestUrl(site: WebSiteId, value: unknown): URL | undefined {
  if (typeof value !== 'string' || value.length > 4096 || /[\p{Cc}\p{Cf}\s]/u.test(value)) return;
  let url: URL;
  try { url = new URL(value); } catch { return; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return;
  if (!WEB_SITE_CONFIG[site].hosts.includes(url.hostname)) return;
  return url;
}

/** An explicit link opener accepts only recognized items, never arbitrary guest URLs. */
export function webItemUrl(site: WebSiteId, value: unknown): string | undefined {
  const item = readMusicLink(value);
  return item?.provider === site ? item.url : undefined;
}

/** Spotify's own explicit app fallback signal, not a finding about DRM or account state. */
export function spotifyAppHandoff(value: unknown): boolean {
  const url = webGuestUrl('spotify', value);
  return !!url && url.hostname === 'open.spotify.com' && url.searchParams.get('fallback') === 'getapp'
    && url.searchParams.get('app_open_trigger') === 'user_action' && !!webItemUrl('spotify', url.href);
}

/** Try the same public Spotify item in the guest without replaying the app handoff. */
export function spotifyWebRetryUrl(value: unknown, tried?: ReadonlySet<string>): string | undefined {
  const item = spotifyAppHandoff(value) ? webItemUrl('spotify', value) : undefined;
  return item && !tried?.has(item) ? item : undefined;
}

/** Bound the guest-local memory; revisiting a different item does not spend its attempt. */
export function rememberSpotifyWebRetry(tried: Set<string>, item: string) {
  tried.add(item);
  if (tried.size > 16) {
    const oldest = tried.values().next().value;
    if (oldest) tried.delete(oldest);
  }
}

/** Browser fallback includes only a public item or home, never auth or session parameters. */
export function spotifyBrowserUrl(value: unknown): string {
  return webItemUrl('spotify', value) ?? WEB_SITE_CONFIG.spotify.home;
}

/** Never instrument identity, OAuth, or a general provider home page. */
export function webPlayerUrl(site: WebSiteId, value: unknown): URL | undefined {
  const url = webGuestUrl(site, value);
  if (!url || !WEB_SITE_CONFIG[site].player.includes(url.hostname) || (site === 'spotify' && spotifyAppHandoff(url.href))) return;
  let path: string;
  try { path = decodeURIComponent(url.pathname); } catch { return; }
  if (/^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(?:login|log-in|signin|sign-in|signup|authorize|oauth|auth|callback|challenge|captcha)(?:\/|$)/iu.test(path)) return;
  return url;
}

/** Sharing does not expose a page's fragment. */
export function webSiteUrl(site: WebSiteId, value: unknown) {
  const url = webGuestUrl(site, value);
  if (!url || url.hash) return;
  return url.toString();
}

export const webCoverUrl = (id: string) => `luma://app/media/web-cover/${id}`;
export const WEB_COVER_ROUTE = /^\/media\/web-cover\/([a-f0-9-]{36})$/u;

/** Where the guest starts when the service's own page is opened from Luma. */
export const webSiteHome = (site: WebSiteId) => WEB_SITE_CONFIG[site].home;

export interface WebListen {
  site: WebSiteId;
  title: string;
  artist: string;
  /** Optional Luma-protocol cover of this session; older entries simply have none. */
  cover?: string;
  /** Canonical provider track page, if the live player identified one. */
  link?: string;
  at: number;
}

export const readWebListens = (value: unknown): WebListen[] => {
  if (!Array.isArray(value)) return [];
  const items: WebListen[] = [];
  for (const entry of value.slice(0, 60)) {
    if (!entry || typeof entry !== 'object') continue;
    const data = entry as Record<string, unknown>;
    const site = readWebSite(data.site);
    const title = text(data.title);
    if (!site || !title) continue;
    const link = webTrackLink(site, data.link);
    items.push({
      site, title, artist: text(data.artist, 120),
      ...(link ? { link } : {}),
      ...(typeof data.cover === 'string' && /^luma:\/\/app\/media\/web-cover\/[a-f0-9-]{36}$/u.test(data.cover) ? { cover: data.cover } : {}),
      at: typeof data.at === 'number' && Number.isFinite(data.at) && data.at > 0 ? data.at : 0,
    });
  }
  return items;
};

/** Same listen is not recorded twice in a row; the newest entry stays first. */
export const rememberWebListen = (list: readonly WebListen[], entry: WebListen): WebListen[] => {
  const link = webTrackLink(entry.site, entry.link);
  const current = entry.link === link ? entry : { ...entry, link };
  const same = (other: WebListen) => other.site === entry.site
    && other.title.toLocaleLowerCase() === entry.title.toLocaleLowerCase()
    && other.artist.toLocaleLowerCase() === entry.artist.toLocaleLowerCase()
    && (!other.link || !link || other.link === link);
  const [head, ...tail] = list;
  // Metadata may arrive after playback starts. Enrich the same listen in place,
  // but leave its timestamp and list identity alone when nothing new was learned.
  if (head && same(head)) {
    const nextLink = head.link ?? link;
    const nextCover = head.cover ?? entry.cover;
    if (nextLink === head.link && nextCover === head.cover) return list as WebListen[];
    return [{ ...head, ...(nextLink ? { link: nextLink } : {}), ...(nextCover ? { cover: nextCover } : {}) }, ...tail];
  }
  return [current, ...list.filter((other) => !same(other))].slice(0, 60);
};

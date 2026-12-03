/**
 * A guest web player for the services Luma cannot stream on its own: Яндекс Музыка and
 * the Spotify web player. Luma mirrors what the page itself reports (Media Session and
 * its own <audio> element) and presses the page's media keys. It never reads
 * credentials, page scripts or media addresses.
 */

export const WEB_SITES = ['yandex', 'spotify'] as const;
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
  /** Hosts that only appear while the site asks someone to sign in. */
  auth: readonly string[];
  /** Hosts allowed to serve the cover Luma mirrors into its own player. */
  artwork: readonly string[];
}

export const WEB_SITE_CONFIG: Record<WebSiteId, WebSiteConfig> = {
  yandex: {
    label: 'Яндекс Музыка',
    partition: 'persist:luma-yandex-site',
    home: 'https://music.yandex.ru/',
    hosts: ['music.yandex.ru', 'music.yandex.com', 'yandex.ru', 'passport.yandex.ru', 'passport.yandex.com', 'oauth.yandex.ru'],
    auth: ['passport.yandex.ru', 'passport.yandex.com', 'oauth.yandex.ru'],
    artwork: ['avatars.yandex.net', 'music.yandex.ru', 'music.yandex.com'],
  },
  spotify: {
    label: 'Spotify',
    partition: 'persist:luma-spotify-site',
    home: 'https://open.spotify.com/',
    hosts: ['open.spotify.com', 'accounts.spotify.com'],
    auth: ['accounts.spotify.com'],
    artwork: ['i.scdn.co'],
  },
};

export interface WebNowPlaying {
  title: string;
  artist: string;
  playing: boolean;
  /** Seconds into the track and its length, when the page exposes an <audio> element. */
  position?: number;
  duration?: number;
}

export interface WebSiteState {
  /** The address bar's host, so the panel can say where the guest is. */
  host: string;
  phase: 'loading' | 'ready' | 'failed' | 'closed';
  back: boolean;
  signIn: boolean;
  track?: WebNowPlaying;
  /** Ephemeral image address from Luma's own protocol; no site URL reaches the renderer. */
  cover?: string;
}

export const WEB_TRANSPORT = ['previous', 'toggle', 'next'] as const;
export type WebTransport = typeof WEB_TRANSPORT[number];
export type WebSiteAction = WebTransport | 'seek' | 'back' | 'reload' | 'home';
export const readWebAction = (value: unknown): WebSiteAction | undefined =>
  typeof value === 'string' && ([...WEB_TRANSPORT, 'seek', 'back', 'reload', 'home'] as readonly string[]).includes(value)
    ? value as WebSiteAction : undefined;

export interface WebBounds { x: number; y: number; width: number; height: number }

export function readWebBounds(value: unknown): WebBounds | null | undefined {
  if (value === null) return null;
  if (!value || typeof value !== 'object') return undefined;
  const box = value as Partial<WebBounds>;
  const numbers = [box.x, box.y, box.width, box.height];
  if (!numbers.every((part) => typeof part === 'number' && Number.isFinite(part))) return undefined;
  const [x, y, width, height] = numbers as number[];
  if (width < 120 || height < 80 || width > 8192 || height > 8192) return null;
  return { x: Math.max(0, Math.round(x)), y: Math.max(0, Math.round(y)), width: Math.round(width), height: Math.round(height) };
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
  return {
    title,
    artist: text(data.artist, 120),
    playing: data.playing === true,
    ...(position === undefined ? {} : { position }),
    ...(duration && duration > 0 ? { duration } : {}),
  };
}

/** Only the service's own https pages: no credentials, no ports, no other origins. */
export function webSiteUrl(site: WebSiteId, value: unknown) {
  if (typeof value !== 'string' || value.length > 4096 || /[\p{Cc}\p{Cf}\s]/u.test(value)) return;
  let url: URL;
  try { url = new URL(value); } catch { return; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) return;
  if (!WEB_SITE_CONFIG[site].hosts.includes(url.hostname)) return;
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
    items.push({
      site, title, artist: text(data.artist, 120),
      ...(typeof data.cover === 'string' && /^luma:\/\/app\/media\/web-cover\/[a-f0-9-]{36}$/u.test(data.cover) ? { cover: data.cover } : {}),
      at: typeof data.at === 'number' && Number.isFinite(data.at) && data.at > 0 ? data.at : 0,
    });
  }
  return items;
};

/** Same listen is not recorded twice in a row; the newest entry stays first. */
export const rememberWebListen = (list: readonly WebListen[], entry: WebListen): WebListen[] => {
  const same = (other: WebListen) => other.site === entry.site
    && other.title.toLocaleLowerCase() === entry.title.toLocaleLowerCase()
    && other.artist.toLocaleLowerCase() === entry.artist.toLocaleLowerCase();
  // The guest is polled while it plays: an unchanged head returns the very same list so
  // the caller can skip a state update.
  if (list[0] && same(list[0])) return list as WebListen[];
  return [entry, ...list.filter((other) => !same(other))].slice(0, 60);
};

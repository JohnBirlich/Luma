import { readLocalLyrics, readLyricsQuery, timedLines } from './lyrics.js';
import type { LyricLine, Lyrics, LyricsQuery } from './lyrics.js';
import { readLimitedBody } from './metadata-service.js';
import { createPublicJsonRequest, type PublicApiFetch } from './public-json.js';
import { cleanTrackText, musicSearchKey } from './russian.js';

export const NETEASE_ORIGIN = 'https://music.163.com';
const SEARCH = `${NETEASE_ORIGIN}/api/search/get`;
const LYRIC = `${NETEASE_ORIGIN}/api/song/lyric`;
const MAX_SEARCH_JSON = 192 * 1024;
const MAX_LYRIC_JSON = 192 * 1024;
const MAX_SONGS = 10;
const MAX_LINES = 600;
const MAX_WORDS = 80;

const text = (value: unknown, limit = 300) => typeof value === 'string' ? cleanTrackText(value).slice(0, limit) : '';
const seconds = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 3600 ? value : undefined;

/** Studio credits come first in NetEase lyrics, at a fractional timestamp. They are not song lines. */
const CREDIT = /^\s*(?:作词|作曲|编曲|制作人|词|曲|混音|母带|录音|人声|和声|吉他|贝斯|鼓|弦乐|监制|统筹|出品|发行|策划|设计|OP|SP|录音室|录音师)\s*[::]/u;
const PLACEHOLDER = /^\s*(?:纯音乐[，,]?\s*请欣赏|暂无歌词|此歌曲为没有填词的纯音乐)\s*$/u;

export function cleanNeteaseLines(value: string) {
  return value.split('\n').map((line) => line.trimEnd())
    .filter((line) => {
      const body = line.replace(/^(?:\[\d{1,3}:[0-5]\d(?:[.:]\d{1,3})?\])+/, '').trim();
      return !body || (!CREDIT.test(body) && !PLACEHOLDER.test(body));
    }).join('\n').replace(/^\n+|\n+$/g, '');
}

/** Word-by-word lines: `[line start ms,line duration ms](word start ms,word duration ms,0)word…` */
export function readNeteaseWordLines(value: unknown): LyricLine[] | undefined {
  if (typeof value !== 'string' || !value.trim() || value.length > 256 * 1024) return;
  const lines: LyricLine[] = [];
  for (const row of value.split('\n').slice(0, MAX_LINES)) {
    const head = /^\[(\d{1,7}),(\d{1,7})\]/.exec(row.trim());
    if (!head) continue;
    const start = Number(head[1]), span = Number(head[2]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(span) || start < 0 || start > 86_400_000) continue;
    const words: { time: number; end: number; text: string }[] = [];
    for (const match of row.trim().slice(head[0].length).matchAll(/\((\d{1,7}),(\d{1,7}),-?\d{1,3}\)([^(]*)/g)) {
      const start = Number(match[1]), duration = Number(match[2]);
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(duration) || start < 0 || words.length >= MAX_WORDS) continue;
      const segment = match[3].replace(/\p{Cc}/gu, ' ');
      if (!segment.trim()) continue;
      // Divide once: millisecond sums keep exact values.
      words.push({ time: start / 1000, end: (start + duration) / 1000, text: segment });
    }
    const line = words.map(({ text: segment }) => segment).join('').trim();
    if (!line || CREDIT.test(line) || PLACEHOLDER.test(line)) continue;
    lines.push({ time: start / 1000, end: (start + span) / 1000, text: line, words });
  }
  return lines.length ? lines : undefined;
}

/** Attach a translation only where the timestamps agree; a different line count is not aligned. */
export function translateLines(lines: LyricLine[], translation: string): LyricLine[] | undefined {
  const rows = timedLines(translation);
  if (rows.length < 2 || !lines.length) return;
  const byTime = new Map<number, string>();
  for (const row of rows) if (row.text.trim()) byTime.set(Math.round(row.time * 100) / 100, row.text.trim());
  let matched = 0;
  const output = lines.map((line) => {
    const translated = byTime.get(Math.round(line.time * 100) / 100);
    if (translated === undefined) return line;
    matched++;
    return { ...line, translation: translated };
  });
  return matched >= Math.max(2, Math.ceil(lines.length * 0.6)) ? output : undefined;
}

interface Song { id: number; title: string; artist: string; duration?: number }

export function chooseNeteaseSong(songs: unknown, query: LyricsQuery): Song | undefined {
  if (!Array.isArray(songs)) return;
  const sameTitle = musicSearchKey(query.title), sameArtist = musicSearchKey(query.artist);
  let found: Song | undefined;
  for (const row of songs.slice(0, MAX_SONGS)) {
    const item = row as Record<string, unknown> | null;
    const id = typeof item?.id === 'number' && Number.isSafeInteger(item.id) && item.id > 0 ? item.id : 0;
    const title = text(item?.name);
    const artists = Array.isArray(item?.artists) ? item.artists : [];
    const artist = artists.map((entry) => text((entry as Record<string, unknown> | null)?.name, 120)).filter(Boolean).join(' & ');
    const duration = typeof item?.duration === 'number' ? seconds(item.duration / 1000) : undefined;
    if (!id || musicSearchKey(title) !== sameTitle || musicSearchKey(artist) !== sameArtist) continue;
    if (query.duration !== undefined && (duration === undefined || Math.abs(duration - query.duration) > 2)) continue;
    if (found) return undefined;
    found = { id, title, artist, ...(duration && { duration }) };
  }
  return found;
}

export function createNeteaseLookup(fetcher: PublicApiFetch = fetch, version = 'dev', desktop = false) {
  const headers: Record<string, string> = desktop
    ? { 'User-Agent': `LumaPlayer/${version} (https://github.com/JohnBirlich/Luma)`, Referer: `${NETEASE_ORIGIN}/` }
    : {};
  const json = createPublicJsonRequest(fetcher, { spacing: 500, limit: MAX_SEARCH_JSON, missing404: true });

  return async (input: unknown, signal: AbortSignal): Promise<Lyrics | null> => {
    const query = readLyricsQuery(input);
    if (!query) return null;
    signal.throwIfAborted();
    const search = new URL(SEARCH);
    search.searchParams.set('s', `${query.title} ${query.artist}`.slice(0, 200));
    search.searchParams.set('type', '1');
    search.searchParams.set('limit', String(MAX_SONGS));
    search.searchParams.set('offset', '0');
    const found = await json(search, signal, { headers }) as { result?: { songs?: unknown } } | null;
    if (found === null) return null;
    const song = chooseNeteaseSong(found?.result?.songs, query);
    if (!song) return null;
    const lyricUrl = new URL(LYRIC);
    lyricUrl.searchParams.set('id', String(song.id));
    for (const key of ['lv', 'kv', 'tv', 'yv']) lyricUrl.searchParams.set(key, '-1');
    const payload = await json(lyricUrl, signal, { headers }) as Record<string, unknown> | null;
    if (payload === null) return null;
    const body = (key: string) => (payload[key] as { lyric?: unknown } | null)?.lyric;
    const synced = typeof body('lrc') === 'string' ? cleanNeteaseLines(body('lrc') as string) : '';
    const wordLines = readNeteaseWordLines(body('yrc'));
    const translation = typeof body('tlyric') === 'string' ? cleanNeteaseLines(body('tlyric') as string) : '';
    const credit = { name: 'NetEase Cloud Music', url: `${NETEASE_ORIGIN}/song?id=${song.id}` };
    const base = synced ? readLocalLyrics(undefined, synced) : undefined;
    const lines = wordLines ?? (synced ? timedLines(synced) : []);
    const translated = lines.length && translation ? translateLines(lines, translation) : undefined;
    if (translated) return { instrumental: false, ...(base ?? {}), ...(wordLines ? { wordLines: translated } : { synced }), credit };
    if (wordLines) return { instrumental: false, wordLines, credit, ...(base?.synced ? { synced: base.synced } : {}) };
    return base ? { ...base, credit } : null;
  };
}

export function isNeteaseSongPage(value: unknown): value is string {
  return typeof value === 'string' && /^https:\/\/music\.163\.com\/song\?id=\d{1,12}$/.test(value);
}

import { appApiAgent } from './app-info.js';
import { readLocalLyrics, readLyricsQuery, MAX_LYRIC_FILE } from './lyrics.js';
import type { Lyrics, LyricsQuery } from './lyrics.js';
import { readWordTimedLyrics } from './lyricsfile.js';
import { readLimitedBody } from './metadata-service.js';
import { createPublicJsonRequest, type PublicApiFetch } from './public-json.js';
import { cleanTrackText, musicSearchKey } from './russian.js';

export const LRC_RED_ORIGIN = 'https://lrc.red';
/** The API asks every client to identify itself with a link and a contact address. */
export const LRC_RED_CONTACT = 'johnbirlich@gmail.com';
const SEARCH = `${LRC_RED_ORIGIN}/search.json`;
const MAX_TRACK_JSON = 96 * 1024;
const MAX_LYRICSFILE = 256 * 1024;
const MAX_HITS = 30;
const ISRC = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/;

export function lrcRedClient(version = 'dev') {
  return `${appApiAgent(version)} ${LRC_RED_CONTACT}`;
}

interface Hit { isrc: string; title: string; artist: string; album?: string; duration?: number; page?: string }

const text = (value: unknown, limit = 300) => typeof value === 'string' ? cleanTrackText(value).slice(0, limit) : '';
const seconds = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 3600 ? value : undefined;

/** One recording, not a cover or a differently timed edit. Ambiguity is not treated as a match. */
export function chooseLrcRedHit(hits: unknown, query: LyricsQuery): Hit | undefined {
  if (!Array.isArray(hits)) return;
  const sameTitle = musicSearchKey(query.title), sameArtist = musicSearchKey(query.artist);
  let found: Hit | undefined;
  for (const row of hits.slice(0, MAX_HITS)) {
    const item = row as Record<string, unknown> | null;
    const isrc = typeof item?.isrc === 'string' ? item.isrc.trim().toUpperCase() : '';
    const title = text(item?.title), artist = text(item?.artist), duration = seconds(item?.duration);
    if (!ISRC.test(isrc) || musicSearchKey(title) !== sameTitle || musicSearchKey(artist) !== sameArtist) continue;
    if (query.duration !== undefined && (duration === undefined || Math.abs(duration - query.duration) > 2)) continue;
    if (found) return undefined;
    found = { isrc, title, artist, ...(text(item?.album) && { album: text(item?.album) }), ...(duration && { duration }) };
  }
  return found;
}

function readFiles(value: unknown): { ttml?: string; lrc?: string; lyricsfile?: string } {
  const files = (value as Record<string, unknown> | null)?.files;
  if (!files || typeof files !== 'object') return {};
  const output: { ttml?: string; lrc?: string; lyricsfile?: string } = {};
  for (const key of ['ttml', 'lrc', 'lyricsfile'] as const) {
    const url = (files as Record<string, unknown>)[key];
    if (typeof url !== 'string' || url.length > 512) continue;
    try {
      const parsed = new URL(url);
      if (parsed.origin === LRC_RED_ORIGIN && parsed.protocol === 'https:') output[key] = parsed.href;
    } catch { /* A malformed link simply means this format is unavailable. */ }
  }
  return output;
}

export function createLrcRedLookup(fetcher: PublicApiFetch = fetch, version = 'dev', desktop = false) {
  const client = lrcRedClient(version);
  const headers: Record<string, string> = { 'X-Client-ID': client, ...(desktop && { 'User-Agent': client }) };
  const json = createPublicJsonRequest(fetcher, { spacing: 400, limit: MAX_TRACK_JSON, missing404: true });

  async function download(url: string, signal: AbortSignal, limit: number) {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
    const response = await fetcher(url, {
      signal: deadline, headers: { ...headers, Accept: 'text/plain' }, credentials: 'omit',
      redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store',
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      return undefined;
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(await readLimitedBody(response, limit, deadline));
  }

  return async (input: unknown, signal: AbortSignal): Promise<Lyrics | null> => {
    const query = readLyricsQuery(input);
    if (!query) return null;
    signal.throwIfAborted();
    let isrc = query.isrc;
    if (!isrc) {
      const search = new URL(SEARCH);
      search.searchParams.set('q', `${query.title} ${query.artist}`.slice(0, 200));
      const hits = (await json(search, signal, { headers })) as { hits?: unknown } | null;
      if (hits === null) return null;
      isrc = chooseLrcRedHit(hits?.hits, query)?.isrc;
      if (!isrc) return null;
    }
    const track = (await json(new URL(`${LRC_RED_ORIGIN}/s/${isrc}.json`), signal, { headers })) as Record<string, unknown> | null;
    if (track === null) return null;
    // The ISRC identifies the recording; still refuse a page that describes something else.
    if (musicSearchKey(text(track.title)) !== musicSearchKey(query.title)) return null;
    const files = readFiles(track);
    const credit = { name: 'lrc.red', url: `${LRC_RED_ORIGIN}/s/${isrc}` };
    const recording = { title: query.title, artist: query.artist, duration: query.duration ?? seconds(track.duration) ?? 0 };
    if (track.sync === 'word' && files.lyricsfile) {
      const source = await download(files.lyricsfile, signal, MAX_LYRICSFILE);
      const wordLines = source && recording.duration ? readWordTimedLyrics(source, recording) : undefined;
      if (wordLines?.length) {
        const synced = wordLines.map(({ time, text: line }) => `[${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}]${line}`).join('\n');
        return { instrumental: false, synced, wordLines, credit };
      }
    }
    if (!files.lrc) return null;
    const lrc = await download(files.lrc, signal, MAX_LYRIC_FILE);
    const lyrics = lrc ? readLocalLyrics(undefined, lrc) : null;
    return lyrics ? { ...lyrics, credit } : null;
  };
}

/** Only the credit pages this app can produce may be opened in the browser. */
export function isLrcRedPage(value: unknown): value is string {
  return typeof value === 'string' && /^https:\/\/lrc\.red\/s\/\w{1,40}$/.test(value);
}

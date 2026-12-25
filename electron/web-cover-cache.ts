import { WEB_SITE_CONFIG } from '../src/shared/web-site.js';
import type { WebSiteId } from '../src/shared/web-site.js';

export const MAX_WEB_COVER_BYTES = 3_000_000;
const CACHE_BUDGET = 24_000_000;
const ENTRY_LIMIT = 128;

export interface WebCover { mime: string; bytes: Uint8Array<ArrayBuffer> }
export interface WebCoverTrack { link?: string; title: string; artist: string; duration?: number }

export function webCoverTrackIdentity(previous: WebCoverTrack, current: WebCoverTrack): 'same' | 'different' | 'unknown' {
  if (previous.link && current.link && previous.link !== current.link) return 'different';
  if (!previous.title || !current.title) return 'unknown';
  if (previous.title !== current.title || (previous.artist && current.artist && previous.artist !== current.artist)) return 'different';
  if (previous.artist !== current.artist) return 'unknown';
  if (previous.link && current.link) return 'same';
  if (!previous.artist || !(previous.duration && previous.duration > 0) || !(current.duration && current.duration > 0)) return 'unknown';
  return Math.abs(previous.duration - current.duration) <= 1 ? 'same' : 'different';
}

/** A missing image is not a new cover, but only retain it for the same recording. */
export function sameWebCoverTrack(previous: WebCoverTrack, current: WebCoverTrack): boolean {
  return webCoverTrackIdentity(previous, current) === 'same';
}

export class WebCoverCache {
  private entries = new Map<string, { site: WebSiteId; cover: WebCover }>();
  private bytes = 0;

  constructor(private budget = CACHE_BUDGET, private limit = ENTRY_LIMIT) {}

  get(id: string): WebCover | undefined {
    const entry = this.entries.get(id);
    if (!entry) return undefined;
    this.entries.delete(id);
    this.entries.set(id, entry);
    return entry.cover;
  }

  put(site: WebSiteId, id: string, cover: WebCover): boolean {
    const size = cover.bytes.byteLength;
    if (!size || size > Math.min(this.budget, MAX_WEB_COVER_BYTES) || this.limit < 1) return false;
    this.delete(id);
    this.entries.set(id, { site, cover });
    this.bytes += size;
    while (this.bytes > this.budget || this.entries.size > this.limit) {
      this.delete(this.entries.keys().next().value!);
    }
    return true;
  }

  deleteSite(site: WebSiteId) {
    for (const [id, entry] of this.entries) if (entry.site === site) this.delete(id);
  }

  private delete(id: string) {
    const entry = this.entries.get(id);
    if (entry) {
      this.bytes -= entry.cover.bytes.byteLength;
      this.entries.delete(id);
    }
  }
}

export function allowedWebCoverUrl(value: string, site: WebSiteId): boolean {
  const url = URL.parse(value);
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password) return false;
  // Yandex's modern first-party CDN serves player covers. Accept only music artwork
  // namespaces on this additional hostname, not arbitrary avatar/proxy endpoints.
  if (site === 'yandex' && url.hostname === 'music-avatars.music.yandex.net') {
    // Only the album thumbnail route used by the desktop player, never a
    // different avatar service, arbitrary URL parameters or an original file.
    return !url.search && !url.hash && /^\/get-music-content\/\d+\/[\w.-]+\/\d{2,4}x\d{2,4}$/u.test(url.pathname);
  }
  if (site === 'yandex' && url.hostname === 'avatars.mds.yandex.net') {
    return !url.search && /^\/get-music-(?:content|misc)\/[\w.-]+\/[\w.-]+\/[\w.-]+$/u.test(url.pathname);
  }
  return WEB_SITE_CONFIG[site].artwork.includes(url.hostname);
}

/** Prefer a display-sized image for the same album, leaving all original URLs as fallbacks. */
export function webCoverCandidates(values: readonly string[], site: WebSiteId): string[] {
  const allowed = [...new Set(values.filter((value) => allowedWebCoverUrl(value, site)))];
  if (['apple', 'youtube', 'soundcloud'].includes(site)) {
    const larger = allowed.flatMap(value => {
      const url = new URL(value);
      if (url.search || url.hash) return [];
      if (site === 'soundcloud') url.pathname = url.pathname.replace(/-(?:large|small|t67x67|t200x200)\.(jpg|png)$/, '-t500x500.$1');
      if (site === 'apple') url.pathname = url.pathname.replace(/\/\d{1,3}x\d{1,3}bb\.(jpg|png|webp)$/, '/1000x1000bb.$1');
      if (site === 'youtube' && url.hostname === 'lh3.googleusercontent.com') url.pathname = url.pathname.replace(/=w\d{1,3}-h\d{1,3}(?=-|$)/, '=w800-h800');
      return url.href !== value && allowedWebCoverUrl(url.href, site) ? [url.href] : [];
    });
    return [...new Set([...larger.slice(0,1), ...allowed])];
  }
  if (site !== 'yandex' || !allowed.length) return allowed;
  const primary = new URL(allowed[0]);
  if (primary.search || primary.hash
    || !['music-avatars.music.yandex.net', 'avatars.mds.yandex.net', 'avatars.yandex.net'].includes(primary.hostname)
    || !/^\/get-music-(?:content|misc)\/[\w.-]+\/[\w.-]+\/\d{2,4}x\d{2,4}$/u.test(primary.pathname)) return allowed;
  const match = /\/(\d{2,4})x\1$/u.exec(primary.pathname);
  if (!match || Number(match[1]) >= 600) return allowed;
  primary.pathname = primary.pathname.slice(0, -match[0].length) + '/600x600';
  const preferred = primary.href;
  return allowedWebCoverUrl(preferred, site) ? [preferred, ...allowed.filter((value) => value !== preferred)] : allowed;
}

export async function readWebCover(response: Response, maxBytes = MAX_WEB_COVER_BYTES): Promise<WebCover | undefined> {
  const mime = response.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
  const length = response.headers.get('content-length');
  if (!response.ok || !response.body || !/^image\/(?:jpeg|png|webp|gif|avif)$/u.test(mime)
    || (length !== null && (!/^\d+$/u.test(length) || Number(length) > maxBytes))) {
    await response.body?.cancel().catch(() => undefined);
    return undefined;
  }
  const reader = response.body.getReader();
  try {
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return undefined;
      }
      chunks.push(part.value);
    }
    if (!size) return undefined;
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const part of chunks) {
      bytes.set(part, offset);
      offset += part.byteLength;
    }
    return { mime, bytes };
  } finally { reader.releaseLock(); }
}

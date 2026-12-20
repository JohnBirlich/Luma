import { WEB_SITE_CONFIG } from '../src/shared/web-site.js';
import type { WebSiteId } from '../src/shared/web-site.js';

export const MAX_WEB_COVER_BYTES = 3_000_000;
const CACHE_BUDGET = 24_000_000;
const ENTRY_LIMIT = 128;

export interface WebCover { mime: string; bytes: Uint8Array<ArrayBuffer> }
export interface WebCoverTrack { link?: string; title: string; artist: string; duration?: number }

/** A missing image is not a new cover, but only retain it for the same recording. */
export function sameWebCoverTrack(previous: WebCoverTrack, current: WebCoverTrack): boolean {
  if (!previous.title || previous.title !== current.title || previous.artist !== current.artist) return false;
  if (previous.link && current.link) return previous.link === current.link;
  return !!previous.artist && previous.duration !== undefined && current.duration !== undefined
    && previous.duration > 0 && current.duration > 0 && Math.abs(previous.duration - current.duration) <= 1;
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

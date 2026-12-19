import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, extname, isAbsolute, join } from 'node:path';
import { parseFile } from 'music-metadata';
import { writeProfileFile } from './atomic-write.js';
import { lyricsFromTags, MAX_LYRIC_FILE, readLocalLyrics } from '../src/shared/lyrics.js';
import { audioMime, emptyImport, readGenres, trackInfo, usableArtwork } from '../src/shared/media.js';
import { readIsrc } from '../src/shared/recording-match.js';
import { readAudioFormat } from '../src/shared/audio-quality.js';
import type { AudioFormat } from '../src/shared/audio-quality.js';
import type { ImportResult, Track } from '../src/shared/media.js';

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const COVER_EXTENSIONS = new Set(['jpg', 'png', 'webp', 'gif', 'avif']);
export const APP_ORIGIN = 'luma://app';

interface Entry extends ReturnType<typeof trackInfo> {
  id: string;
  path: string;
  coverExtension?: string;
  format?: AudioFormat;
  textVersion?: 1;
}

function isLocalPath(path: string): boolean {
  return isAbsolute(path) && (process.platform !== 'win32' || /^[a-z]:[\\/]/i.test(path));
}

function isEntry(value: unknown): value is Entry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<Entry>;
  return typeof entry.id === 'string' && UUID.test(entry.id)
    && typeof entry.path === 'string' && isLocalPath(entry.path) && !!audioMime(entry.path)
    && typeof entry.title === 'string' && typeof entry.artist === 'string' && typeof entry.album === 'string'
    && typeof entry.duration === 'number' && Number.isFinite(entry.duration) && entry.duration >= 0
    && (entry.coverExtension === undefined || COVER_EXTENSIONS.has(entry.coverExtension));
}

const pathKey = (path: string) => process.platform === 'win32' ? path.toLowerCase() : path;

export class DesktopLibrary {
  private entries: Entry[];
  private mutations: Promise<unknown> = Promise.resolve();

  private constructor(private directory: string, entries: Entry[], private recoverySource?: Buffer) {
    this.entries = entries;
  }

  static async open(directory: string) {
    await mkdir(join(directory, 'covers'), { recursive: true });
    const index = join(directory, 'library.json');
    try {
      const source = await readFile(index);
      const data: unknown = JSON.parse(source.toString('utf8'));
      if (!Array.isArray(data)) throw new SyntaxError('Invalid library index');
      const entries = data.filter(isEntry);
      return new DesktopLibrary(directory, entries, entries.length < data.length ? source : undefined);
    } catch (error) {
      if (error instanceof SyntaxError) {
        await rename(index, `${index}.invalid-${Date.now()}`);
      } else if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
      return new DesktopLibrary(directory, []);
    }
  }

  list(): Track[] {
    return this.entries.map(({ id, path, title, artist, album, duration, coverExtension, textVersion, genres, format, isrc }) => {
      const tags = { title, artist, album };
      const tagsGenres = readGenres(genres);
      // Old profiles are repaired for display without rewriting their metadata or changing track IDs.
      const info = textVersion === 1 ? { ...tags, duration, ...(tagsGenres && { genres: tagsGenres }) } : trackInfo(basename(path), tags, duration);
      return {
        id, ...info, isrc: readIsrc(isrc), fileName: basename(path), format: readAudioFormat(format), audioUrl: `${APP_ORIGIN}/media/audio/${id}`,
        artworkUrl: coverExtension ? `${APP_ORIGIN}/media/cover/${id}` : undefined,
      };
    });
  }

  mediaPath(id: string, kind: 'audio' | 'cover'): string | undefined {
    const entry = this.entries.find((item) => item.id === id);
    if (!entry) return undefined;
    return kind === 'audio' ? entry.path : this.coverPath(entry);
  }

  async audioFormat(id: unknown): Promise<AudioFormat | null> {
    const entry = typeof id === 'string' && UUID.test(id) ? this.entries.find((track) => track.id === id) : undefined;
    if (!entry) return null;
    const existing = readAudioFormat(entry.format);
    if (existing) return existing;
    const tags = await parseFile(entry.path, { skipCovers: true }).catch(() => undefined);
    return readAudioFormat(tags?.format) ?? null;
  }

  async lyrics(id: unknown) {
    const entry = typeof id === 'string' && UUID.test(id) ? this.entries.find((track) => track.id === id) : undefined;
    if (!entry) return null;
    const stem = entry.path.slice(0, -extname(entry.path).length);
    const readSidecar = async (extension: string) => {
      const path = stem + extension;
      const info = await lstat(path).catch(() => undefined);
      return info?.isFile() && info.size <= MAX_LYRIC_FILE ? readFile(path, 'utf8').then((text) => text.length <= MAX_LYRIC_FILE ? text : undefined, () => undefined) : undefined;
    };
    const local = readLocalLyrics(await readSidecar('.lyrics.txt'), await readSidecar('.lrc'));
    if (local) return local;
    const tags = await parseFile(entry.path, { skipCovers: true }).catch(() => undefined);
    return lyricsFromTags(tags?.common.lyrics);
  }

  importPaths(paths: string[]): Promise<ImportResult> {
    return this.serialize(async () => {
      const result = emptyImport([]);
      const known = new Set(this.entries.map((item) => pathKey(item.path)));
      const additions: Entry[] = [];
      for (const input of paths) {
        const name = basename(input);
        if (!isLocalPath(input) || !audioMime(name)) {
          result.failures.push({ name, message: 'Неподдерживаемый тип локального аудиофайла.' });
          continue;
        }
        let path: string;
        try {
          path = await realpath(input);
          if (!isLocalPath(path) || !audioMime(path)) throw new Error('Not a local audio path');
          const info = await stat(path);
          if (!info.isFile() || !info.size) throw new Error('Not a non-empty file');
        } catch {
          result.failures.push({ name, message: 'Файл не найден или недоступен.' });
          continue;
        }
        if (known.has(pathKey(path))) {
          result.duplicates++;
          continue;
        }
        // An untagged file (or one the tag parser cannot read) can still be playable.
        const metadata = await parseFile(path, { duration: true }).catch(() => undefined);
        const entry: Entry = {
          id: randomUUID(), path, textVersion: 1, format: readAudioFormat(metadata?.format),
          ...trackInfo(name, metadata?.common, metadata?.format.duration),
        };
        const artwork = usableArtwork(metadata?.common.picture);
        if (artwork) {
          entry.coverExtension = artwork.extension;
          try {
            await writeFile(this.coverPath(entry)!, artwork.image.data);
          } catch {
            delete entry.coverExtension;
          }
        }
        additions.push(entry);
        known.add(pathKey(path));
      }
      if (additions.length) {
        try {
          await this.save([...this.entries, ...additions]);
        } catch (error) {
          await Promise.all(additions.map((entry) => this.deleteCover(entry)));
          throw error;
        }
      }
      result.tracks = this.list();
      result.added = additions.map(({ id }) => id);
      return result;
    });
  }

  remove(id: string): Promise<Track[]> {
    return this.serialize(async () => {
      const entry = this.entries.find((item) => item.id === id);
      if (entry) {
        await this.save(this.entries.filter((item) => item.id !== id));
        await this.deleteCover(entry);
      }
      return this.list();
    });
  }

  private coverPath(entry: Entry) {
    return entry.coverExtension && join(this.directory, 'covers', `${entry.id}.${entry.coverExtension}`);
  }

  private async deleteCover(entry: Entry) {
    const cover = this.coverPath(entry);
    if (cover) await rm(cover, { force: true }).catch(() => undefined);
  }

  private serialize<T>(task: () => Promise<T>) {
    const operation = this.mutations.then(task);
    this.mutations = operation.catch(() => undefined);
    return operation;
  }

  private async save(entries: Entry[]) {
    const path = join(this.directory, 'library.json');
    if (this.recoverySource) {
      if (!(await readFile(path)).equals(this.recoverySource)) throw new Error('Library index changed before recovery');
      await writeFile(`${path}.recovery-${Date.now()}-${randomUUID()}`, this.recoverySource, {
        flag: 'wx', mode: 0o600, flush: true,
      });
      this.recoverySource = undefined;
    }
    await writeProfileFile(path, JSON.stringify(entries, null, 2));
    this.entries = entries;
  }
}

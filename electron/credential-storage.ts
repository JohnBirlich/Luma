import { randomUUID } from 'node:crypto';
import { lstat, open, readFile, rename, rm } from 'node:fs/promises';
import { constants } from 'node:fs';
import type { SafeStorage } from 'electron';

const LEGACY_PREFIX = Buffer.from('luma-plain-v1\n', 'utf8');
const LIMIT = 8 * 1024;
type Storage = Pick<SafeStorage, 'isEncryptionAvailable' | 'encryptString' | 'decryptString' | 'getSelectedStorageBackend'>;
const blocked = (): never => { throw new Error('Secure credential storage is unavailable'); };
const memoryOnly: Storage = {
  isEncryptionAvailable: () => false,
  encryptString: blocked,
  decryptString: blocked,
  getSelectedStorageBackend: () => 'basic_text',
};

async function readProfileFile(file: string) {
  const stat = await lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink()) return;
  const handle = await open(file, constants.O_RDONLY | (process.platform !== 'win32' ? constants.O_NOFOLLOW : 0));
  try {
    const current = await handle.stat();
    if (!current.isFile() || current.dev !== stat.dev || current.ino !== stat.ino) return;
    const bytes = Buffer.alloc(LIMIT + 1);
    let offset = 0;
    while (offset < bytes.byteLength) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    return { bytes: bytes.subarray(0, offset), dev: current.dev, ino: current.ino };
  } finally { await handle.close(); }
}

function isLegacy(bytes: Buffer) {
  return bytes.subarray(0, LEGACY_PREFIX.byteLength).equals(LEGACY_PREFIX);
}

/** Load only via the OS keystore. When possible, replace the exact old plaintext file atomically. */
export async function credentialStorage(file: string, storage: Storage, platform = process.platform): Promise<Storage> {
  let temp: string | undefined;
  try {
    let source;
    try { source = await readProfileFile(file); }
    catch (error) {
      if ((error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') return storage;
      throw error;
    }
    if (!source || source.bytes.byteLength > LIMIT) return memoryOnly;
    if (!isLegacy(source.bytes)) return storage;
    if (!storage.isEncryptionAvailable()
      || (platform === 'linux' && storage.getSelectedStorageBackend() === 'basic_text')) return memoryOnly;
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(source.bytes.subarray(LEGACY_PREFIX.byteLength));
    const data: unknown = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return memoryOnly;
    const encrypted = storage.encryptString(text);
    if (!encrypted.byteLength || encrypted.byteLength > LIMIT || isLegacy(encrypted)
      || encrypted.equals(Buffer.from(text, 'utf8')) || storage.decryptString(encrypted) !== text) return memoryOnly;
    temp = `${file}.migration-${randomUUID()}.tmp`;
    const dest = await open(temp, 'wx', 0o600);
    try { await dest.writeFile(encrypted); await dest.sync(); }
    finally { await dest.close(); }
    const verified = await readFile(temp);
    if (!verified.equals(encrypted) || storage.decryptString(verified) !== text) return memoryOnly;
    const current = await readProfileFile(file);
    if (!current || current.dev !== source.dev || current.ino !== source.ino || !current.bytes.equals(source.bytes)) return memoryOnly;
    await rename(temp, file);
    temp = undefined;
    return storage;
  } catch {
    // Don't read, delete or overwrite a plaintext file if its encrypted replacement could not be verified.
    return memoryOnly;
  } finally { if (temp) await rm(temp, { force: true }).catch(() => {}); }
}

export type SecureCredentialStorage = Storage;

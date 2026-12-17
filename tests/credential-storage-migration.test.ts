import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { credentialStorage } from '../electron/credential-storage.js';

const title = '{"name": "Проверка", "enabled": false}\n';
const legacy = Buffer.from('luma-plain-v1\n' + title);
const storage = {
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => 'gnome_libsecret' as const,
  // Fake cipher to check exact round-trip. No real credentials or keystore.
  encryptString: (text: string) => Buffer.from(text).map((value) => value ^ 0x37),
  decryptString: (bytes: Buffer) => bytes.map((value) => value ^ 0x37).toString('utf8'),
};

async function fixture(fn: (file: string, dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'luma-credential-migration-'));
  const file = join(dir, 'music-services.bin');
  try { await fn(file, dir); }
  finally { await rm(dir, { recursive: true, force: true }); }
}

test('migrates only the marked legacy format and preserves exact UTF-8 bytes', async () => {
  await fixture(async (file, dir) => {
    await writeFile(file, legacy);
    assert.equal(await credentialStorage(file, storage), storage);
    const encrypted = await readFile(file);
    assert.notDeepEqual(encrypted, legacy);
    assert.equal(storage.decryptString(encrypted), title);
    assert.deepEqual(await readdir(dir), ['music-services.bin']);
    assert.equal(await credentialStorage(file, storage), storage);
    assert.deepEqual(await readFile(file), encrypted);
  });
});

test('missing OS encryption and Linux basic-text backend cannot load or rewrite the legacy file', async () => {
  await fixture(async (file) => {
    await writeFile(file, legacy);
    for (const unavailable of [
      { ...storage, isEncryptionAvailable: () => false },
      { ...storage, getSelectedStorageBackend: () => 'basic_text' as const },
    ]) {
      const sessionOnly = await credentialStorage(file, unavailable, 'linux');
      assert.equal(sessionOnly.isEncryptionAvailable(), false);
      assert.throws(() => sessionOnly.decryptString(legacy));
      assert.deepEqual(await readFile(file), legacy);
    }
  });
});

test('failed encrypted read-back preserves original and leaves no migration temp file', async () => {
  await fixture(async (file, dir) => {
    await writeFile(file, legacy);
    let read = 0;
    const damaged = { ...storage, decryptString: (bytes: Buffer) => ++read === 1 ? storage.decryptString(bytes) : '' };
    const sessionOnly = await credentialStorage(file, damaged);
    assert.equal(sessionOnly.isEncryptionAvailable(), false);
    assert.deepEqual(await readFile(file), legacy);
    assert.deepEqual(await readdir(dir), ['music-services.bin']);
  });
});

test('new profile stays writable; malformed or oversized existing profiles are not overwritten by migration', async () => {
  await fixture(async (file) => {
    assert.equal(await credentialStorage(file, storage), storage);
    for (const blob of [Buffer.from('luma-plain-v1\n[]'), Buffer.alloc(8193)]) {
      await writeFile(file, blob);
      assert.equal((await credentialStorage(file, storage)).isEncryptionAvailable(), false);
      assert.deepEqual(await readFile(file), blob);
    }
  });
});

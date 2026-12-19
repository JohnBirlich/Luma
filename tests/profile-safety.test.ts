import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DesktopDiagnostics } from '../electron/diagnostics.js';
import { DesktopLabs } from '../electron/labs.js';
import { DesktopLibrary } from '../electron/library.js';
import { clearListeningHistory, decodePreferences, encodePreferences, listeningHistorySize } from '../src/player/preferences.js';
import { startQueue } from '../src/shared/queue.js';
import { removeLibrarySelection } from '../src/shared/selection.js';

async function temporary(t: { after(action: () => Promise<void>): void }) {
  const dir = await mkdtemp(join(tmpdir(), 'luma-profile-safety-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

const trackId = '084b5b28-eb22-44ed-88be-bde72db5b998';

test('a partially invalid index backs up the exact original bytes before replacing it', async (t) => {
  const dir = await temporary(t);
  const index = join(dir, 'library.json');
  const audio = join(dir, 'demo.mp3');
  const file = Buffer.from([1, 2, 3]);
  await writeFile(audio, file);
  const good = { id: trackId, path: audio, title: 'Пробный', artist: 'Example', album: '', duration: 12 };
  const raw = Buffer.from(JSON.stringify([good, { ...good, id: 'legacy-id', title: 'May be recoverable' }], null, 2) + '\n');
  await writeFile(index, raw);
  const library = await DesktopLibrary.open(dir);
  assert.deepEqual(library.list().map(({ id }) => id), [trackId]);
  assert.deepEqual(await readFile(index), raw);
  await library.remove(trackId);
  assert.equal(await readFile(index, 'utf8'), '[]');
  const copies = (await readdir(dir)).filter((file) => file.startsWith('library.json.recovery-'));
  assert.equal(copies.length, 1);
  assert.deepEqual(await readFile(join(dir, copies[0])), raw);
  assert.deepEqual(await readFile(audio), file);
});

test('the app refuses to overwrite an index that changed before recovery', async (t) => {
  const dir = await temporary(t);
  const index = join(dir, 'library.json');
  const good = { id: trackId, path: join(dir, 'demo.mp3'), title: 'One', artist: '', album: '', duration: 12 };
  await writeFile(index, JSON.stringify([good, null]));
  const library = await DesktopLibrary.open(dir);
  const replacement = JSON.stringify([good, { ...good, id: '4ef34cc9-13ff-4349-a08f-fb2e2f1908cb' }]);
  await writeFile(index, replacement);
  await assert.rejects(library.remove(trackId), /changed before recovery/u);
  assert.equal(await readFile(index, 'utf8'), replacement);
  assert.equal(library.list().length, 1);
});

test('concurrent lab patches persist in order and a failed write preserves the last durable state', async (t) => {
  const dir = await temporary(t);
  const file = join(dir, 'labs.json');
  const open = () => new DesktopLabs(() => file);
  const labs = open();
  await Promise.all([labs.update({ vkDomain: 'vk.com' }), labs.update({ proxy: { host: 'fixture.invalid', port: '1080' } })]);
  const durable = await open().load();
  assert.equal(durable.vkDomain, 'vk.com');
  assert.equal(durable.proxy.host, 'fixture.invalid');
  const backup = join(dir, 'original-labs.json');
  await rename(file, backup);
  await mkdir(file);
  await assert.rejects(labs.update({ proxy: { enabled: true } }));
  assert.deepEqual(labs.value, durable);
  assert.deepEqual(JSON.parse(await readFile(backup, 'utf8')), durable);
  await rm(file, { recursive: true });
  await rename(backup, file);
  await labs.update({ proxy: { enabled: true } });
  assert.equal((await open().load()).proxy.enabled, true);
});

test('diagnostic clear retains memory and old file on write failure, then succeeds on retry', async (t) => {
  const dir = await temporary(t);
  const file = join(dir, 'logs', 'diagnostics.json');
  const open = () => DesktopDiagnostics.open(dir, { version: '2.3.0', mode: 'desktop' }, 'Fixture', () => true);
  const journal = await open();
  journal.renderer('audio.error', { code: 4 });
  await journal.flush();
  const previous = await readFile(file, 'utf8');
  assert.equal(journal.snapshot().entries.length, 1);
  const backup = join(dir, 'old-log.json');
  await rename(file, backup);
  await mkdir(file);
  await assert.rejects(journal.clear());
  assert.equal(journal.snapshot().storage, 'session');
  assert.equal(journal.snapshot().entries.length, 1);
  assert.equal(await readFile(backup, 'utf8'), previous);
  await rm(file, { recursive: true });
  await rename(backup, file);
  assert.equal((await open()).snapshot().entries.length, 1);
  assert.deepEqual((await journal.clear()).entries, []);
  assert.equal(await readFile(file, 'utf8'), '[]');
  assert.deepEqual((await open()).snapshot().entries, []);
});

test('a queued flush cannot restore journal entries after clear', async (t) => {
  const dir = await temporary(t);
  const journal = await DesktopDiagnostics.open(dir, { version: '2.3.0', mode: 'desktop' }, 'Fixture', () => true);
  journal.renderer('audio.error', { code: 4 });
  const clearing = journal.clear();
  journal.renderer('audio.error', { code: 3 });
  await Promise.all([clearing, journal.flush()]);
  assert.equal(await readFile(join(dir, 'logs', 'diagnostics.json'), 'utf8'), '[]');
  journal.renderer('audio.error', { code: 2 });
  await journal.flush();
  assert.equal(journal.snapshot().entries[0]?.values.code, 2);
});

test('web-only history is counted and clearing all sources preserves favorites, statistics and queue', () => {
  const current = decodePreferences(null);
  const at = Date.now();
  const webRecent = [{ site: 'spotify' as const, title: 'Example', artist: '', at }, { site: 'yandex' as const, title: 'Example', artist: '', at }];
  assert.equal(listeningHistorySize({ ...current, webRecent }), 2);
  const queue = startQueue([trackId]);
  const preferences = { ...current, webRecent, recent: [trackId], vkRecent: [{ title: 'Fixture', artist: '', at }],
    favorites: [trackId], stats: { ...current.stats, spotifySeconds: 30 } };
  assert.equal(listeningHistorySize(preferences), 4);
  const cleared = clearListeningHistory(preferences);
  const restored = decodePreferences(encodePreferences(cleared, queue));
  assert.equal(listeningHistorySize(restored), 0);
  assert.deepEqual(restored.favorites, [trackId]);
  assert.equal(restored.stats.spotifySeconds, 30);
  assert.deepEqual(restored.queue, queue);
});

test('bulk removal counts failures, continues, and reaches the last item of large selections', async () => {
  const ids = Array.from({ length: 510 }, (_, i) => String(i));
  const pending = new Set(ids);
  assert.deepEqual(await removeLibrarySelection([...ids, '1'], async (id) => {
    if (id === '2') throw new Error('inaccessible profile');
    if (id === '500') return false;
    return pending.delete(id);
  }), { removed: 508, failed: 2 });
  assert.deepEqual([...pending], ['2', '500']);
});

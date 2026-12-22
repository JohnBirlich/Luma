import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createVkMixStart } from '../src/player/vk-mix-start.js';
import { commitPlaylistChanges, decodePreferences, encodePreferences } from '../src/player/preferences.js';
import { startQueue } from '../src/shared/queue.js';

type Phase = 'loading' | 'ready' | 'failed' | 'closed';
const view = (id = 1, phase: Phase = 'ready', signIn = false) => ({ id, state: { phase, signIn }, resetting: false });
function guest(initial?: ReturnType<typeof view>) {
  let current = initial;
  const calls = { open: 0, prepare: 0, play: 0 };
  return {
    calls, set(v?: ReturnType<typeof view>) { current = v; },
    current: () => current,
    open() { calls.open++; current = view(7, 'loading'); return current.id; },
    async prepare() { calls.prepare++; return true; },
    async play() { calls.play++; return true; },
  };
}

test('VK cold Mix: no history or rendered guest; await the new session and dispatch only once', async () => {
  const api = guest(), gate = createVkMixStart();
  const first = gate.start(api), second = gate.start(api);
  assert.equal(first, second);
  await Promise.resolve();
  assert.deepEqual(api.calls, { open: 1, prepare: 0, play: 0 });
  api.set(view(7));
  assert.equal(await first, 'started');
  assert.deepEqual(api.calls, { open: 1, prepare: 1, play: 1 });
});

test('VK Mix gives sign-in feedback without preparing playback or starting after login', async () => {
  const api = guest(view(1, 'ready', true)), gate = createVkMixStart();
  assert.equal(await gate.start(api), 'sign-in');
  api.set(view());
  await Promise.resolve();
  assert.deepEqual(api.calls, { open: 0, prepare: 0, play: 0 });
  assert.equal(await gate.start(api), 'started');
  assert.equal(api.calls.play, 1);
});

test('VK Mix times out without dispatch; explicit retry is allowed', async () => {
  const api = guest(view(4, 'loading')), gate = createVkMixStart();
  assert.equal(await gate.start(api, 4), 'timeout');
  assert.equal(api.calls.play, 0);
  api.set(view(4));
  assert.equal(await gate.start(api), 'started');
  assert.equal(api.calls.open, 0);
});

test('leaving before cold open, cancelling while loading, and replacing a session cannot start a mix', async () => {
  const gate = createVkMixStart(), cold = guest();
  const neverOpened = gate.start(cold); gate.cancel();
  assert.equal(await neverOpened, 'cancelled'); assert.equal(cold.calls.open, 0);
  const api = guest(view(4, 'loading'));
  const load = gate.start(api); await Promise.resolve(); gate.cancel(); api.set(view(4));
  assert.equal(await load, 'cancelled');
  api.set(view(4, 'loading'));const pending = gate.start(api); await Promise.resolve(); api.set(view(5));
  assert.equal(await pending, 'cancelled');assert.equal(api.calls.play, 0);
});

test('VK Mix cannot play over a source that did not pause, or if guest changes during preparation', async () => {
  const api = guest(view()), gate = createVkMixStart();
  assert.equal(await gate.start({ ...api, prepare: async () => false }), 'source-busy');
  assert.equal(await gate.start({ ...api, prepare: async () => { api.set(view(9)); return true; } }), 'cancelled');
  assert.equal(api.calls.play, 0);
});

test('VK Mix: a failed guest is recreated, while an unsuccessful native play is not retried automatically', async () => {
  const api = guest(view(1, 'failed')), gate = createVkMixStart();
  const first = gate.start({ ...api, play: async () => { api.calls.play++; return false; } });
  await Promise.resolve(); api.set(view(7));
  assert.equal(await first, 'failed');assert.deepEqual(api.calls,{open:1,prepare:1,play:1});
});

test('playlist save: quota error leaves both existing profile and preview unapplied; retry persists before success', () => {
  const initial = decodePreferences(null), queue = startQueue(['file-one','file-two'],'file-one');
  const existing = { id:'list-01234567-aaaa-bbbb-cccc-0123456789ab', title:'Existing', trackIds:['file-one'] };
  const imported = { id:'list-11234567-aaaa-bbbb-cccc-0123456789ab', title:'Import', trackIds:['file-two','file-one'] };
  const profile = { ...initial, playlists:[existing], favorites:['file-one'], volume:.71 };
  let stored = encodePreferences(profile, queue), permit = false, applies = 0;
  const before = stored, key = 'luma-player:v1';
  const descriptor = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{setItem(k:string,v:string) {
    assert.equal(k,key);if(!permit)throw new DOMException('Storage full','QuotaExceededError');stored=v;
  }}});
  const patch = { playlists:[imported,existing],onlineRefs:profile.onlineRefs };
  const apply = () => { applies++; assert.deepEqual(decodePreferences(stored).playlists,patch.playlists); };
  try {
    assert.equal(commitPlaylistChanges(profile,queue,patch,apply),'storage-error');
    assert.equal(applies,0); assert.equal(stored,before); assert.deepEqual(profile.playlists,[existing]);
    permit=true;
    assert.equal(commitPlaylistChanges(profile,queue,patch,apply),'saved');
    assert.equal(applies,1);const restored=decodePreferences(stored);assert.deepEqual(restored.playlists,patch.playlists);
    assert.deepEqual(restored.favorites,['file-one']);assert.equal(restored.volume,.71);
    assert.deepEqual(restored.queue?.order,['file-one','file-two']);
  } finally {
    if(descriptor)Object.defineProperty(globalThis,'localStorage',descriptor);else Reflect.deleteProperty(globalThis,'localStorage');
  }
});

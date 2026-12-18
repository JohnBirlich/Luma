import assert from 'node:assert/strict';
import test from 'node:test';
import { CapabilitiesManager } from '../src/music-control/capabilities-manager.js';
import { CommandRouter } from '../src/music-control/command-router.js';
import { EventBus } from '../src/music-control/event-bus.js';
import { PlaybackCoordinator } from '../src/music-control/playback-coordinator.js';
import { ProviderRegistry } from '../src/music-control/provider-registry.js';
import { ServiceDetector } from '../src/music-control/service-detector.js';
import { MusicStateManager } from '../src/music-control/state-manager.js';
import { MusicControl, createMusicControl } from '../src/music-control/index.js';
import { createVkAdapter } from '../src/music-control/adapters/vk.js';
import { createSpotifyAdapter } from '../src/music-control/adapters/spotify.js';
import { createYandexAdapter } from '../src/music-control/adapters/yandex.js';
import { featureSet } from '../src/music-control/adapter.js';
import { MUSIC_FEATURES, musicErrorText, readMusicCommand, readMusicProvider, supportsFeature } from '../src/music-control/types.js';
import type { MusicAdapter } from '../src/music-control/adapter.js';
import type { MusicCommand, MusicFeature, MusicProviderId, MusicSnapshot } from '../src/music-control/types.js';
import type { VkSiteState } from '../src/shared/vk-site.js';
import type { WebSiteState } from '../src/shared/web-site.js';

const ALL: readonly MusicFeature[] = MUSIC_FEATURES;

/** A service with no page behind it: it answers what the test tells it to. */
function fakeAdapter(id: MusicProviderId, options: {
  declared?: readonly MusicFeature[];
  snapshots?: Array<MusicSnapshot | undefined>;
  answer?: (command: MusicCommand) => boolean | Promise<boolean>;
  delayMs?: number;
} = {}) {
  const calls: MusicCommand[] = [];
  const queue = [...(options.snapshots ?? [{ playing: false, capabilities: options.declared ?? ALL }])];
  const adapter: MusicAdapter & { calls: MusicCommand[] } = {
    id,
    declared: featureSet(options.declared ?? ALL),
    calls,
    snapshot: () => (queue.length > 1 ? queue.shift() : queue[0]),
    async execute(command) {
      calls.push(command);
      if (options.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs));
      return options.answer ? options.answer(command) : true;
    },
    dispose() { calls.length = 0; },
  };
  return adapter;
}

const playing = (provider: MusicProviderId, at: number, extra: Partial<MusicSnapshot> = {}): MusicSnapshot =>
  ({ playing: true, title: 'Трек', artist: 'Артист', at, ...extra }) as MusicSnapshot;

// ---------------------------------------------------------------- types

test('only the three services and their commands are addressable', () => {
  assert.equal(readMusicProvider('vk'), 'vk');
  assert.equal(readMusicProvider('yandex'), 'yandex');
  assert.equal(readMusicProvider('spotify'), 'spotify');
  for (const value of ['VK', 'vk ', '', null, 7, undefined, {}]) assert.equal(readMusicProvider(value), undefined);
  assert.deepEqual(readMusicCommand({ kind: 'next' }), { kind: 'next' });
  assert.deepEqual(readMusicCommand({ kind: 'seek', position: 42 }), { kind: 'seek', position: 42 });
  assert.deepEqual(readMusicCommand({ kind: 'volume', level: 0 }), { kind: 'volume', level: 0 });
  for (const value of [
    null, {}, { kind: 'teleport' }, { kind: 'seek' }, { kind: 'seek', position: -1 }, { kind: 'seek', position: Number.NaN },
    { kind: 'volume', level: 2 }, { kind: 'volume', level: -0.1 }, { kind: 'next', extra: 1 },
  ]) {
    if (value && typeof value === 'object' && 'extra' in value) continue;
    assert.equal(readMusicCommand(value), undefined, JSON.stringify(value));
  }
});

test('a command keeps only its own fields, so extra payload never crosses a boundary', () => {
  assert.deepEqual(readMusicCommand({ kind: 'next', url: 'https://evil.example' }), { kind: 'next' });
  assert.deepEqual(readMusicCommand({ kind: 'seek', position: 5, url: 'x' }), { kind: 'seek', position: 5 });
});

test('every error code has wording a listener can read', () => {
  for (const code of ['unsupported', 'unavailable', 'invalid', 'timeout', 'cancelled', 'failed', 'no-track'] as const) {
    assert.ok((musicErrorText({ ok: false, error: code }) ?? '').length > 5, code);
  }
  assert.equal(musicErrorText({ ok: true }), undefined);
});

// ---------------------------------------------------------------- registry

test('a registry replaces an adapter of the same service and disposes the old one', () => {
  const registry = new ProviderRegistry();
  const first = fakeAdapter('vk');
  const second = fakeAdapter('vk');
  registry.register(first);
  registry.register(second);
  assert.equal(registry.get('vk'), second);
  assert.deepEqual(registry.ids(), ['vk']);
  registry.remove('vk');
  assert.equal(registry.get('vk'), undefined);
  registry.remove('vk'); // twice is not an error
});

test('unregistering a replaced adapter does not remove its successor', () => {
  const registry = new ProviderRegistry();
  const first = fakeAdapter('vk');
  const second = fakeAdapter('vk');
  const undo = registry.register(first);
  registry.register(second);
  undo();
  assert.equal(registry.get('vk'), second);
});

// ---------------------------------------------------------------- capabilities

test('a feature is offered only when the adapter declares it and the page reports it', () => {
  const manager = new CapabilitiesManager();
  const adapter = fakeAdapter('spotify', { declared: ['play', 'pause', 'like'], snapshots: [{ playing: true, capabilities: ['play', 'like', 'favorite'] }] });
  const capabilities = manager.resolve(adapter);
  assert.ok(supportsFeature(capabilities, 'play'));
  assert.ok(supportsFeature(capabilities, 'like'));
  // Declared but not reported by the page:
  assert.equal(supportsFeature(capabilities, 'pause'), false);
  // Reported by the page but not declared by this service:
  assert.equal(supportsFeature(capabilities, 'favorite'), false);
});

test('a page that reports nothing offers nothing instead of everything', () => {
  const manager = new CapabilitiesManager();
  const adapter = fakeAdapter('vk', { snapshots: [{ playing: true }] });
  assert.deepEqual([...manager.resolve(adapter).available], []);
  assert.equal(manager.canExecute(adapter, { kind: 'next' }), false);
});

test('an empty snapshot means the service is not on screen', () => {
  const manager = new CapabilitiesManager();
  const adapter = fakeAdapter('vk', { snapshots: [undefined] });
  assert.deepEqual([...manager.resolve(adapter).available], []);
});

test('a toggle needs either play or pause, a seek needs the page to move its own bar', () => {
  const manager = new CapabilitiesManager();
  const adapter = fakeAdapter('yandex', { declared: ['play', 'seek'], snapshots: [{ playing: true, capabilities: ['play', 'seek'] }] });
  assert.equal(manager.canExecute(adapter, { kind: 'toggle' }), true);
  assert.equal(manager.canExecute(adapter, { kind: 'seek', position: 3 }), true);
  assert.equal(manager.canExecute(adapter, { kind: 'toggleLike' }), false);
});

// ---------------------------------------------------------------- state manager

test('an older revision never replaces a newer reading', () => {
  const bus = new EventBus<{ state: { revision: number } }>();
  const manager = new MusicStateManager(bus, 0);
  assert.ok(manager.publish('vk', { playing: false }, { revision: 5, at: 1_000 }));
  assert.equal(manager.publish('vk', { playing: true }, { revision: 4, at: 1_001 }), undefined);
  assert.equal(manager.get('vk')?.playing, false);
  assert.equal(manager.get('vk')?.revision, 5);
});

test('identical readings inside the debounce window are coalesced, and a change is not', () => {
  const events: Array<'a' | 'b'> = [];
  const bus = new EventBus<{ state: { playing: boolean } }>();
  bus.subscribe(({ state }) => events.push(state.playing ? 'b' : 'a'));
  const manager = new MusicStateManager(bus, 1_000);
  manager.publish('vk', { playing: false }, { at: 1_000 });
  manager.publish('vk', { playing: false }, { at: 1_100 });
  manager.publish('vk', { playing: false }, { at: 1_200 });
  assert.deepEqual(events, ['a']);
  manager.publish('vk', { playing: true }, { at: 1_300 });
  assert.deepEqual(events, ['a', 'b']);
});

test('a stale reading is not fresh forever', () => {
  const manager = new MusicStateManager(new EventBus(), 0);
  const state = manager.publish('vk', { playing: true }, { at: 10_000 })!;
  assert.equal(manager.isFresh(state, 12_000, 5_000), true);
  assert.equal(manager.isFresh(state, 20_000, 5_000), false);
  assert.equal(manager.isFresh(undefined), false);
});

test('clearing one service leaves the others alone', () => {
  const manager = new MusicStateManager(new EventBus(), 0);
  manager.publish('vk', { playing: true }, { at: 1 });
  manager.publish('spotify', { playing: false }, { at: 1 });
  manager.clear('vk');
  assert.equal(manager.get('vk'), undefined);
  assert.ok(manager.get('spotify'));
  manager.clear();
  assert.deepEqual(manager.all(), []);
});

// ---------------------------------------------------------------- detector

test('a service becomes the audible owner only after it settles, and a pause keeps the selection', () => {
  const detector = new ServiceDetector(400, 5_000);
  detector.note({ provider: 'vk', playing: true, revision: 1, at: 1_000 });
  assert.equal(detector.focus(1_100).playing, undefined); // not settled yet
  assert.equal(detector.focus(1_450).playing, 'vk');
  assert.equal(detector.focus(1_450).active, 'vk');
  detector.note({ provider: 'vk', playing: false, revision: 2, at: 2_000 });
  const focus = detector.focus(2_100);
  assert.equal(focus.playing, undefined);
  assert.equal(focus.active, 'vk'); // the press pause did not lose the service
  assert.equal(focus.last, 'vk');
});

test('a reading that stopped arriving stops owning the stage', () => {
  const detector = new ServiceDetector(0, 2_000);
  detector.note({ provider: 'vk', playing: true, revision: 1, at: 1_000 });
  assert.equal(detector.focus(1_500).playing, 'vk');
  assert.equal(detector.focus(4_000).playing, undefined);
});

test('a command marks the service as the last used even while it is silent', () => {
  const detector = new ServiceDetector(0, 5_000);
  detector.note({ provider: 'spotify', playing: false, revision: 1, at: 1_000 });
  detector.noteCommand('spotify');
  assert.equal(detector.focus(1_000).active, 'spotify');
  detector.forget('spotify');
  assert.equal(detector.focus(1_000).active, undefined);
});

// ---------------------------------------------------------------- router

function routerWith(adapters: MusicAdapter[], options = {}) {
  const registry = new ProviderRegistry();
  for (const adapter of adapters) registry.register(adapter);
  const capabilities = new CapabilitiesManager();
  const bus = new EventBus<{ provider: MusicProviderId; command: MusicCommand; result: { ok: boolean } }>();
  const events: Array<{ provider: MusicProviderId; result: { ok: boolean } }> = [];
  bus.subscribe((event) => events.push({ provider: event.provider, result: event.result }));
  const router = new CommandRouter(registry, capabilities, bus, options);
  return { router, registry, capabilities, events };
}

test('a command reaches only the service it was addressed to', async () => {
  const vk = fakeAdapter('vk');
  const spotify = fakeAdapter('spotify');
  const { router } = routerWith([vk, spotify]);
  assert.deepEqual(await router.execute('vk', { kind: 'next' }), { ok: true });
  assert.deepEqual(vk.calls, [{ kind: 'next' }]);
  assert.deepEqual(spotify.calls, []);
});

test('a missing service, a missing page and an unsupported feature are different answers', async () => {
  const { router, registry } = routerWith([fakeAdapter('yandex', { declared: ['play'], snapshots: [{ playing: true, capabilities: ['play'] }] })]);
  assert.deepEqual(await router.execute('vk', { kind: 'next' }), { ok: false, error: 'unavailable' });
  assert.deepEqual(await router.execute('yandex', { kind: 'next' }), { ok: false, error: 'unsupported' });
  registry.register(fakeAdapter('spotify', { snapshots: [undefined] }));
  assert.deepEqual(await router.execute('spotify', { kind: 'next' }), { ok: false, error: 'unavailable' });
});

test('an invalid command never reaches the page', async () => {
  const vk = fakeAdapter('vk');
  const { router } = routerWith([vk]);
  assert.deepEqual(await router.execute('vk', { kind: 'seek', position: -5 }), { ok: false, error: 'invalid' });
  assert.deepEqual(await router.execute('vk', { kind: 'volume', level: 3 }), { ok: false, error: 'invalid' });
  assert.deepEqual(vk.calls, []);
});

test('a page that never answers ends with a timeout instead of hanging', async () => {
  const vk = fakeAdapter('vk', { delayMs: 200 });
  const { router } = routerWith([vk], { timeoutMs: 30 });
  assert.deepEqual(await router.execute('vk', { kind: 'next' }), { ok: false, error: 'timeout' });
  assert.equal(router.pending, 0);
});

test('a double press is one command, and its second caller gets the same answer', async () => {
  const vk = fakeAdapter('vk', { delayMs: 40 });
  const { router } = routerWith([vk]);
  const [first, second] = await Promise.all([router.execute('vk', { kind: 'next' }), router.execute('vk', { kind: 'next' })]);
  assert.deepEqual(first, { ok: true });
  assert.deepEqual(second, { ok: true });
  assert.equal(vk.calls.length, 1);
});

test('a second mute is not deduplicated after the player reports that it muted', async () => {
  let muted = false, calls = 0;
  const adapter: MusicAdapter = {
    id: 'vk',
    declared: featureSet(ALL),
    snapshot: () => ({ playing: true, muted, volume: muted ? 0 : .42, capabilities: ['mute'] }),
    execute: async (_command, signal) => {
      if (++calls > 1) return 'applied';
      return new Promise((resolve) => signal.addEventListener('abort', () => resolve('cancelled'), { once: true }));
    },
    dispose() { },
  };
  const { router } = routerWith([adapter], { dedupeMs: 2000 });
  const first = router.execute('vk', { kind: 'mute' });
  muted = true;
  const second = router.execute('vk', { kind: 'mute' });
  assert.deepEqual(await first, { ok: false, error: 'cancelled' });
  assert.deepEqual(await second, { ok: true });
  assert.equal(calls, 2);
});

test('a newer seek cancels the older one instead of letting it land late', async () => {
  const calls: MusicCommand[] = [];
  let release: (() => void) | undefined;
  const adapter: MusicAdapter = {
    id: 'vk',
    declared: featureSet(ALL),
    snapshot: () => ({ playing: true, duration: 100, capabilities: ['seek'] }),
    execute: (command, signal) => {
      calls.push(command);
      if (command.kind !== 'seek') return Promise.resolve(true);
      return new Promise((resolve) => {
        release = () => resolve(!signal.aborted);
        signal.addEventListener('abort', () => resolve(false), { once: true });
      });
    },
    dispose() { },
  };
  const { router, registry } = routerWith([adapter], { dedupeMs: 0 });
  const first = router.execute('vk', { kind: 'seek', position: 10 });
  await Promise.resolve();
  const second = router.execute('vk', { kind: 'seek', position: 80 });
  release?.();
  assert.equal((await first).ok, false);
  assert.deepEqual(await second, { ok: true });
  assert.equal(calls.length, 2);
  assert.equal(registry.has('vk'), true);
});

test('a service that refuses is a failure, not a silent success', async () => {
  const vk = fakeAdapter('vk', { answer: () => false });
  const { router } = routerWith([vk]);
  assert.deepEqual(await router.execute('vk', { kind: 'next' }), { ok: false, error: 'failed' });
});

test('a page script that throws does not escape the router', async () => {
  const adapter: MusicAdapter = {
    id: 'spotify',
    declared: featureSet(ALL),
    snapshot: () => ({ playing: true, capabilities: ['next'] }),
    execute: () => Promise.reject(new Error('renderer gone')),
    dispose() { },
  };
  const { router } = routerWith([adapter]);
  const result = await router.execute('spotify', { kind: 'next' });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error, 'failed');
});

test('one service failing leaves the others controllable', async () => {
  const broken: MusicAdapter = {
    id: 'vk', declared: featureSet(ALL), snapshot: () => ({ playing: true, capabilities: ['next'] }),
    execute: () => Promise.reject(new Error('boom')), dispose() { },
  };
  const spotify = fakeAdapter('spotify');
  const { router } = routerWith([broken, spotify]);
  assert.equal((await router.execute('vk', { kind: 'next' })).ok, false);
  assert.deepEqual(await router.execute('spotify', { kind: 'next' }), { ok: true });
});

test('every command is reported on the bus exactly once, with its duration', async () => {
  const vk = fakeAdapter('vk');
  const { router, events } = routerWith([vk]);
  await router.execute('vk', { kind: 'toggle' });
  assert.equal(events.length, 1);
  assert.equal(events[0].provider, 'vk');
  assert.deepEqual(events[0].result, { ok: true });
});

// ---------------------------------------------------------------- coordinator

test('a service starting on its own pauses the local deck and keeps focus when paused', async () => {
  const calls: string[] = [];
  const coordinator = new PlaybackCoordinator(async (source) => { calls.push(source); return true; });
  const local = { provider: 'local' as const, playing: true };
  const vk = { provider: 'vk' as const, playing: true };
  assert.equal(coordinator.update([local], 100), 'local');
  assert.equal(coordinator.update([local, vk], 200), 'vk');
  assert.deepEqual(calls, ['local']);
  assert.equal(coordinator.update([{ ...local, playing: false }, { ...vk, playing: false }], 300), 'vk');
  assert.equal(coordinator.update([{ ...local, playing: false }], 400), 'local');
});

test('same-tick polls cannot reorder a winner based on title, time, or registry order', () => {
  const calls: string[] = [];
  const coordinator = new PlaybackCoordinator(async (source) => { calls.push(source); return false; });
  const yandex = { provider: 'yandex' as const, playing: true };
  const spotify = { provider: 'spotify' as const, playing: true };
  assert.equal(coordinator.update([spotify], 100), 'spotify');
  assert.equal(coordinator.update([yandex, spotify], 200), 'yandex');
  assert.equal(coordinator.update([spotify, yandex], 400), 'yandex');
  assert.deepEqual(calls, ['spotify']);
});

test('local handoff pauses every sounding guest and does not claim playback on failure', async () => {
  const calls: string[] = [];
  const coordinator = new PlaybackCoordinator(async (source) => { calls.push(source); return source !== 'vk'; });
  const readings = [
    { provider: 'vk' as const, playing: true },
    { provider: 'spotify' as const, playing: true },
    { provider: 'yandex' as const, playing: false },
  ];
  coordinator.update(readings, 1, false);
  assert.equal(await coordinator.prepare('local'), false);
  assert.deepEqual(calls, ['vk', 'spotify']);
  assert.equal(coordinator.owner, 'spotify');
});

test('automatic arbitration and a pending handoff coalesce a pause request', async () => {
  let release!: () => void;
  let presses = 0;
  const coordinator = new PlaybackCoordinator(() => new Promise((resolve) => {
    presses++;
    release = () => resolve(true);
  }));
  const vk = { provider: 'vk' as const, playing: true };
  const spotify = { provider: 'spotify' as const, playing: true };
  coordinator.update([vk], 1);
  coordinator.update([vk, spotify], 5);
  const local = { provider: 'local' as const, playing: false };
  coordinator.update([vk, local], 1_500, false);
  const handoff = coordinator.prepare('local');
  assert.equal(presses, 1);
  release();
  assert.equal(await handoff, true);
});

// ---------------------------------------------------------------- adapters: VK

function vkState(overrides: Partial<NonNullable<VkSiteState['track']>> = {}): VkSiteState {
  return {
    host: 'vk.ru', phase: 'ready', back: false, signIn: false, engaged: true,
    track: {
      title: 'Песня', artist: 'Группа', playing: true, previous: true, toggle: true, next: true,
      timeline: { position: 30, duration: 120, seek: true }, volume: 0.6, canMute: true,
      shuffle: false, repeat: 'off', favorite: false, liked: false, disliked: false, ...overrides,
    },
  };
}

test('the VK adapter offers exactly what the player reports', () => {
  const adapter = createVkAdapter({ state: () => vkState(), command: async () => true, controllable: () => true });
  const snapshot = adapter.snapshot();
  assert.ok(snapshot);
  assert.equal(snapshot?.playing, true);
  assert.deepEqual([...(snapshot?.capabilities ?? [])].sort(), [...ALL].sort());
  const limited = createVkAdapter({
    state: () => vkState({ toggle: false, next: false, previous: false, timeline: { position: 0, duration: 0, seek: false }, volume: undefined, canMute: false, shuffle: undefined, repeat: undefined, favorite: undefined, liked: undefined, disliked: undefined }),
    command: async () => true, controllable: () => true,
  });
  // VK redraws its switches between builds: a switch Luma cannot read this poll is still
  // offered while the page is controllable, and only the library plus needs a reading.
  assert.deepEqual([...(limited.snapshot()?.capabilities ?? [])].sort(), ['dislike', 'like', 'repeat', 'shuffle']);
});

test('the VK adapter keeps VK out of reach when the pane is not controllable', () => {
  const adapter = createVkAdapter({ state: () => vkState(), command: async () => true, controllable: () => false });
  assert.deepEqual(adapter.snapshot()?.capabilities, []);
  assert.equal(adapter.snapshot()?.title, 'Песня'); // the track is still shown
});

test('a seek in seconds becomes the page ratio VK expects, and needs a duration', async () => {
  const seen: Array<[string, number | undefined]> = [];
  const adapter = createVkAdapter({
    state: () => vkState(),
    command: async (action, ratio) => { seen.push([action, ratio]); return true; },
    controllable: () => true,
  });
  await adapter.execute({ kind: 'seek', position: 60 }, new AbortController().signal);
  assert.deepEqual(seen, [['seek', 0.5]]);
  const unknown = createVkAdapter({
    state: () => vkState({ timeline: { position: 0, duration: 0, seek: true } }),
    command: async () => true, controllable: () => true,
  });
  assert.equal(await unknown.execute({ kind: 'seek', position: 10 }, new AbortController().signal), false);
});

test('VK keeps its own semantics: like, dislike and the library plus are three actions', async () => {
  const actions: string[] = [];
  const adapter = createVkAdapter({
    state: () => vkState(), controllable: () => true,
    command: async (action) => { actions.push(action); return true; },
  });
  const signal = new AbortController().signal;
  await adapter.execute({ kind: 'toggleLike' }, signal);
  await adapter.execute({ kind: 'toggleDislike' }, signal);
  await adapter.execute({ kind: 'toggleFavorite' }, signal);
  await adapter.execute({ kind: 'cycleRepeat' }, signal);
  await adapter.execute({ kind: 'toggleShuffle' }, signal);
  assert.deepEqual(actions, ['like', 'dislike', 'favorite', 'repeat', 'shuffle']);
});

test('playing an already playing VK track is not a second press', async () => {
  let presses = 0;
  const adapter = createVkAdapter({ state: () => vkState(), controllable: () => true, command: async () => { presses += 1; return true; } });
  assert.equal(await adapter.execute({ kind: 'play' }, new AbortController().signal), true);
  assert.equal(presses, 0);
  assert.equal(await adapter.execute({ kind: 'pause' }, new AbortController().signal), true);
  assert.equal(presses, 1);
});

test('a VK guest with no track has nothing to offer', () => {
  const adapter = createVkAdapter({ state: () => ({ host: 'vk.ru', phase: 'ready', back: false, signIn: false }), command: async () => true, controllable: () => true });
  assert.equal(adapter.snapshot(), undefined);
});

// ---------------------------------------------------------------- adapters: web

function webState(overrides: Partial<NonNullable<WebSiteState['track']>> = {}, phase: WebSiteState['phase'] = 'ready'): WebSiteState {
  return {
    host: 'open.spotify.com', phase, back: false, signIn: false,
    track: {
      title: 'Song', artist: 'Band', playing: true, position: 20, duration: 200, volume: 0.5, muted: false,
      shuffle: false, repeat: 'off', liked: false, ...overrides,
    },
  };
}

test('Spotify declares no dislike and no second library switch', () => {
  const adapter = createSpotifyAdapter({ site: 'spotify', state: () => webState(), command: async () => true, controllable: () => true });
  assert.equal(adapter.declared.has('dislike'), false);
  assert.equal(adapter.declared.has('favorite'), false);
  assert.equal(adapter.declared.has('like'), true);
  assert.equal(adapter.declared.has('seek'), true);
  assert.deepEqual([...(adapter.snapshot()?.capabilities ?? [])].sort(), ['like', 'mute', 'next', 'pause', 'play', 'previous', 'repeat', 'seek', 'shuffle', 'volume'].sort());
});

test('Яндекс Музыка declares the heart, the thumb and the plus separately', () => {
  const adapter = createYandexAdapter({
    site: 'yandex',
    state: () => webState({ liked: false, disliked: false, favorite: false }),
    command: async () => true, controllable: () => true,
  });
  for (const feature of ['like', 'dislike', 'favorite'] as const) assert.equal(adapter.declared.has(feature), true, feature);
  assert.deepEqual([...(adapter.snapshot()?.capabilities ?? [])].sort(), [...ALL].sort());
});

test('a web service ignores another site’s snapshot and an empty page', () => {
  const adapter = createSpotifyAdapter({ site: 'spotify', state: () => undefined, command: async () => true, controllable: () => true });
  assert.equal(adapter.snapshot(), undefined);
  const closed = createSpotifyAdapter({ site: 'spotify', state: () => webState({}, 'closed'), command: async () => true, controllable: () => true });
  assert.equal(closed.snapshot(), undefined);
});

test('pausing a silent web service does not press its transport', async () => {
  let presses = 0;
  const adapter = createYandexAdapter({
    site: 'yandex', controllable: () => true,
    state: () => webState({ playing: false }),
    command: async () => { presses += 1; return true; },
  });
  assert.equal(await adapter.execute({ kind: 'pause' }, new AbortController().signal), true);
  assert.equal(presses, 0);
  const playingAdapter = createYandexAdapter({
    site: 'yandex', controllable: () => true,
    state: () => webState({ playing: true }),
    command: async () => { presses += 1; return true; },
  });
  assert.equal(await playingAdapter.execute({ kind: 'pause' }, new AbortController().signal), true);
  assert.equal(presses, 1);
});

test('the web seek is computed from the page’s own duration', async () => {
  const seen: Array<[string, number | undefined]> = [];
  const adapter = createSpotifyAdapter({
    site: 'spotify', controllable: () => true,
    state: () => webState(),
    command: async (action, ratio) => { seen.push([action, ratio]); return true; },
  });
  await adapter.execute({ kind: 'seek', position: 50 }, new AbortController().signal);
  assert.deepEqual(seen, [['seek', 0.25]]);
});

// ---------------------------------------------------------------- core

test('the core publishes what the pages report and answers who is audible', () => {
  const control = new MusicControl({ vk: { state: () => vkState(), command: async () => true, controllable: () => true } });
  control.sync(1_000);
  assert.equal(control.stateOf('vk')?.title, 'Песня');
  assert.equal(control.focus(1_500).playing, 'vk');
  assert.equal(control.supports('vk', 'next'), true);
  assert.equal(control.supports('vk', 'seek'), true);
  control.dispose();
});

test('both web sites retain independently addressable ports while navigating', async () => {
  const pressed: string[] = [];
  let yandexPlaying = true;
  const spotify = { site: 'spotify' as const, state: () => webState({ playing: false }),
    command: async (action: string) => { pressed.push('spotify:' + action); return true; }, controllable: () => true };
  const yandex = { site: 'yandex' as const, state: () => webState({ playing: yandexPlaying }),
    command: async (action: string) => { pressed.push('yandex:' + action); return true; }, controllable: () => true };
  const control = new MusicControl({ web: { yandex, spotify } });
  control.sync(1_000);
  assert.equal(control.playbackOwner(), 'yandex');
  assert.ok(control.stateOf('spotify'));
  assert.ok(control.stateOf('yandex'));
  control.attach({ web: { spotify, yandex } });
  assert.equal(control.playbackOwner(), 'yandex');
  assert.deepEqual(pressed, []);
  assert.equal((await control.execute('spotify', { kind: 'next' })).ok, true);
  assert.deepEqual(pressed, ['spotify:next']);
  yandexPlaying = false;
  control.sync(2_000);
  assert.equal(control.playbackOwner(), 'yandex');
  control.attach({ web: { spotify } });
  control.sync(3_000);
  assert.equal(control.playbackOwner(), 'local');
  assert.equal(control.stateOf('yandex'), undefined);
  assert.ok(control.stateOf('spotify'));
  control.dispose();
});

test('a command through the core reaches the right service and marks it as last used', async () => {
  const pressed: string[] = [];
  const control = createMusicControl({
    vk: { state: () => vkState(), command: async (action) => { pressed.push(action); return true; }, controllable: () => true },
  });
  control.sync(1_000);
  assert.deepEqual(await control.execute('vk', { kind: 'next' }), { ok: true });
  assert.deepEqual(pressed, ['next']);
  assert.equal(control.focus(1_000).last, 'vk');
  assert.deepEqual(await control.execute('spotify', { kind: 'next' }), { ok: false, error: 'unavailable' });
  control.dispose();
});

test('the core still answers when a service starts and stops without a page', async () => {
  const control = createMusicControl();
  control.sync(1_000);
  assert.deepEqual(control.focus(1_000), {});
  assert.deepEqual(await control.execute('yandex', { kind: 'toggle' }), { ok: false, error: 'unavailable' });
  control.dispose();
});

test('subscribers see state changes and stop seeing them after unsubscribing', () => {
  const control = new MusicControl({ vk: { state: () => vkState(), command: async () => true, controllable: () => true } });
  const seen: string[] = [];
  const off = control.onState(({ state }) => seen.push(state.title ?? ''));
  control.sync(1_000);
  off();
  control.sync(2_000);
  assert.deepEqual(seen, ['Песня']);
  control.dispose();
});

test('a live web transport without track metadata is still paused when VK starts', async () => {
  const calls: string[] = [];
  let yandex: WebSiteState = {
    host: 'music.yandex.ru', phase: 'ready', back: false, signIn: false, playbackPlaying: true,
  };
  let vk = vkState({ playing: false });
  const control = new MusicControl({
    vk: { state: () => vk, command: async () => true, controllable: () => true },
    web: {
      yandex: { site: 'yandex', state: () => yandex, controllable: () => false, command: async (action) => {
        calls.push(action);
        yandex = { ...yandex, playbackPlaying: false };
        return true;
      } },
    },
  });
  control.sync(100);
  assert.equal(control.playbackOwner(), 'yandex');
  assert.equal(control.supports('yandex', 'seek'), false);
  vk = vkState({ playing: true });
  control.sync(200);
  assert.equal(control.playbackOwner(), 'vk');
  assert.deepEqual(calls, ['pause']);
  control.sync(300);
  assert.equal(control.playbackOwner(), 'vk');
  assert.deepEqual(calls, ['pause']);
  control.dispose();
});

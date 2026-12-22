import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { ProviderCommandGate, commandScript } from '../electron/provider-command.js';
import { webCommandConfirmed } from '../electron/web-command-state.js';
import { readProviderCommandRequest } from '../src/shared/provider-command.js';
import type { ProviderCommandRequest, ProviderCommandResult } from '../src/shared/provider-command.js';
import { createSpotifyAdapter } from '../src/music-control/adapters/spotify.js';
import { ProviderRegistry } from '../src/music-control/provider-registry.js';
import { CommandRouter } from '../src/music-control/command-router.js';
import { CapabilitiesManager } from '../src/music-control/capabilities-manager.js';
import { EventBus } from '../src/music-control/event-bus.js';

test('a replaced seek, a cancelled command and a stale document all lose their main-process lease', () => {
  const gate = new ProviderCommandGate();
  const request = (id: string) => ({ id, expiresAt: Date.now() + 5000 });
  const first = gate.begin('seek', request('first'), () => true);
  assert.equal(first.live(), true);
  const second = gate.begin('seek', request('second'), () => true);
  assert.equal(first.live(), false);
  first.done();
  assert.equal(second.live(), true);
  gate.cancel('second');
  assert.equal(second.live(), false);
  const third = gate.begin('transport', request('third'), () => true);
  gate.invalidate();
  assert.equal(third.live(), false);
});

test('a command cannot run after its deadline or in another document at the same address', () => {
  const fn = (timeOrigin: number, now: number) => Function('performance', 'Date', 'location', 'press',
    'return ' + commandScript('press()', 'https://open.spotify.com/', 41, 500))( { timeOrigin }, { now: () => now },
    { href: 'https://open.spotify.com/' }, () => 'pressed');
  assert.equal(fn(41, 499), 'pressed');
  assert.equal(fn(42, 499), false);
  assert.equal(fn(41, 500), false);
  assert.equal(readProviderCommandRequest({ id: 'expired', expiresAt: 0 }, 17), undefined);
});

test('read-back does not treat an omitted mark, unchanged value or different track as success', () => {
  const before = { title: 'Track', artist: 'Artist', playing: true, duration: 200, position: 100, liked: false };
  assert.equal(webCommandConfirmed('like', before, { ...before, liked: undefined }), false);
  assert.equal(webCommandConfirmed('like', before, before), false);
  assert.equal(webCommandConfirmed('like', before, { ...before, title: 'Other', liked: true }), false);
  assert.equal(webCommandConfirmed('like', before, { ...before, liked: true }), true);
  assert.equal(webCommandConfirmed('seek', before, { ...before, position: 36 }, .2), false);
  assert.equal(webCommandConfirmed('seek', before, { ...before, position: 40 }, .2), true);
});

test('real web adapter carries request identity and relays cancellation to the provider', async () => {
  const pending = new Map<string, (result: ProviderCommandResult) => void>();
  const calls: Array<{ action: string; ratio?: number; request: ProviderCommandRequest }> = [];
  const registry = new ProviderRegistry();
  registry.register(createSpotifyAdapter({
    site: 'spotify', controllable: () => true,
    state: () => ({ host: 'open.spotify.com', phase: 'ready', back: false, signIn: false,
      track: { title: 'Track', artist: 'Artist', playing: true, duration: 200 } }),
    command(action, ratio, request) {
      assert.ok(request);
      calls.push({ action, ratio, request });
      return new Promise((resolve) => pending.set(request.id, resolve));
    },
    cancel(id) { pending.get(id)?.('cancelled'); pending.delete(id); },
  }));
  const router = new CommandRouter(registry, new CapabilitiesManager(), new EventBus());
  const first = router.execute('spotify', { kind: 'seek', position: 10 });
  const second = router.execute('spotify', { kind: 'seek', position: 100 });
  assert.equal(calls.length, 2);
  assert.notEqual(calls[0].request.id, calls[1].request.id);
  assert.equal(calls[1].ratio, .5);
  assert.equal(pending.has(calls[0].request.id), false);
  pending.get(calls[1].request.id)?.('applied');
  assert.deepEqual(await first, { ok: false, error: 'cancelled' });
  assert.deepEqual(await second, { ok: true });
  const pause = router.execute('spotify', { kind: 'pause' });
  assert.equal(calls[2].action, 'pause');
  pending.get(calls[2].request.id)?.('unconfirmed');
  assert.deepEqual(await pause, { ok: false, error: 'unconfirmed' });
});

test('track changes need affirmative evidence; Previous may restart the current recording', () => {
  const a = { title: 'One', artist: 'Artist', titleLink: '/track/1', duration: 120, position: 52, playing: true };
  const b = { ...a, position: 0 };
  assert.equal(webCommandConfirmed('previous', a, b), true);
  assert.equal(webCommandConfirmed('previous', b, b), false);
  assert.equal(webCommandConfirmed('previous', { ...a, position: 119 }, b), false);
  assert.equal(webCommandConfirmed('previous', a, { ...b, positionFromInputOnly: true }), false);
  assert.equal(webCommandConfirmed('previous', { ...a, positionFromInputOnly: true }, b), false);
  for (const command of ['next', 'previous'] as const) {
    assert.equal(webCommandConfirmed(command, a, { ...b, titleLink: undefined }), false);
    assert.equal(webCommandConfirmed(command, a, { ...b, titleLink: '/track/2' }), true);
    assert.equal(webCommandConfirmed(command, a, { ...b, title: 'Transient metadata' }), false);
  }
  assert.equal(webCommandConfirmed('next', a, b), false);
});

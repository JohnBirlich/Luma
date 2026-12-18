import assert from 'node:assert/strict';
import test from 'node:test';
import { musicCommandFor, servicePlaybackProps } from '../src/player/musicControls.js';
import type { ServiceControlsInput } from '../src/player/musicControls.js';
import { createVkAdapter } from '../src/music-control/adapters/vk.js';
import { createSpotifyAdapter } from '../src/music-control/adapters/spotify.js';
import type { MusicCapabilities, MusicState } from '../src/music-control/types.js';

const capabilities = (declared: string[], available: string[]): MusicCapabilities =>
  ({ declared: new Set(declared), available: new Set(available) } as MusicCapabilities);

const vkCaps = capabilities(
  ['play', 'pause', 'next', 'previous', 'seek', 'volume', 'mute', 'repeat', 'shuffle', 'like', 'dislike', 'favorite'],
  ['play', 'pause', 'next', 'previous', 'seek', 'volume', 'mute', 'repeat', 'shuffle', 'like', 'dislike', 'favorite'],
);

const vkState: MusicState = {
  provider: 'vk', playing: true, title: 'Песня', artist: 'Группа', revision: 1, at: 1,
  position: 30, duration: 120, volume: 0.6, repeat: 'all', shuffle: true,
  liked: true, disliked: false, favorite: true,
};

function input(overrides: Partial<ServiceControlsInput> = {}): ServiceControlsInput {
  const noop = () => { };
  return {
    source: 'vk', capabilities: vkCaps, state: vkState, playing: true,
    elapsed: 30, duration: 120, volume: 0.6, shuffle: true, repeat: 'all',
    togglePlay: noop, previous: noop, next: noop, seek: noop, toggleShuffle: noop, toggleRepeat: noop,
    toggleMute: noop, setVolume: noop, toggleLike: noop, toggleDislike: noop, toggleFavorite: noop,
    ...overrides,
  };
}

test('VK with a readable player gets the same controls the dock had before', () => {
  const props = servicePlaybackProps(input());
  assert.equal(props.source, 'vk');
  assert.equal(props.canToggle, true);
  assert.equal(props.seekable, true);
  assert.equal(props.canShuffle, true);
  assert.equal(props.canRepeat, true);
  assert.equal(props.canVolume, true);
  assert.equal(props.canMute, true);
  assert.equal(props.hasPrevious, true);
  assert.equal(props.hasNext, true);
  assert.equal(props.shuffle, true);
  assert.equal(props.repeat, 'all');
  assert.deepEqual(props.siteLike, { liked: true, toggle: props.siteLike?.toggle });
  assert.equal(props.siteDislike?.disliked, false);
  assert.equal(props.siteFavorite?.selected, true);
});

test('a service that lacks a switch never gets one, even if a handler is passed', () => {
  const spotifyCaps = capabilities(['play', 'next', 'like'], ['play', 'next', 'like']);
  const props = servicePlaybackProps(input({ source: 'web', capabilities: spotifyCaps }));
  assert.equal(props.canShuffle, false);
  assert.equal(props.canRepeat, false);
  assert.equal(props.canVolume, false);
  assert.equal(props.canMute, false);
  assert.equal(props.hasPrevious, false);
  assert.equal(props.seekable, false);
  assert.equal(props.siteLike?.liked, true);
  assert.equal(props.siteDislike, undefined);
  assert.equal(props.siteFavorite, undefined);
});

test('web feedback keeps its provider name rather than inheriting the VK label', () => {
  for (const [providerName, label] of [['Яндекс Музыка', 'Яндекс Музыка'], ['Spotify', 'Spotify'], [undefined, 'Сервис']]) {
    const props = servicePlaybackProps(input({ source: 'web', providerName }));
    assert.equal(props.siteLike?.providerName, label);
    assert.equal(props.siteDislike?.providerName, label);
    assert.equal(props.siteFavorite?.providerName, label);
  }
  assert.equal(servicePlaybackProps(input()).siteLike?.providerName, undefined);
});

test('a track with no known length is not seekable, and a silent marks field hides its button', () => {
  const noDuration = servicePlaybackProps(input({ duration: 0, elapsed: 0 }));
  assert.equal(noDuration.seekable, false);
  const unreadable = servicePlaybackProps(input({ state: { ...vkState, liked: undefined } }));
  assert.equal(unreadable.siteLike?.liked, false);
});

test('the mapper reads the marks of the service state, not the local library', () => {
  const props = servicePlaybackProps(input({ state: { ...vkState, liked: false, disliked: true, favorite: false } }));
  assert.equal(props.siteLike?.liked, false);
  assert.equal(props.siteDislike?.disliked, true);
  assert.equal(props.siteFavorite?.selected, false);
});

test('every music action of the panes has a neutral command and navigation has none', () => {
  assert.deepEqual(musicCommandFor('toggle'), { kind: 'toggle' });
  assert.deepEqual(musicCommandFor('play'), { kind: 'play' });
  assert.deepEqual(musicCommandFor('pause'), { kind: 'pause' });
  assert.deepEqual(musicCommandFor('previous'), { kind: 'previous' });
  assert.deepEqual(musicCommandFor('next'), { kind: 'next' });
  assert.deepEqual(musicCommandFor('like'), { kind: 'toggleLike' });
  assert.deepEqual(musicCommandFor('dislike'), { kind: 'toggleDislike' });
  assert.deepEqual(musicCommandFor('favorite'), { kind: 'toggleFavorite' });
  assert.deepEqual(musicCommandFor('shuffle'), { kind: 'toggleShuffle' });
  assert.deepEqual(musicCommandFor('repeat'), { kind: 'cycleRepeat' });
  assert.deepEqual(musicCommandFor('mute'), { kind: 'mute' });
  assert.deepEqual(musicCommandFor('volume', 0.25), { kind: 'volume', level: 0.25 });
  for (const action of ['back', 'reload', 'home', 'login', 'music', 'unknown']) assert.equal(musicCommandFor(action), undefined, action);
  // A seek without a length cannot be translated, so the pane keeps its own attempt.
  assert.equal(musicCommandFor('seek', 0.5), undefined);
  assert.equal(musicCommandFor('seek', 0.5, 0), undefined);
  assert.equal(musicCommandFor('seek'), undefined);
  assert.equal(musicCommandFor('volume'), undefined);
});

test('a ratio survives the trip through seconds and back into the service', async () => {
  const ratios: Array<number | undefined> = [];
  const adapter = createVkAdapter({
    state: () => ({
      host: 'vk.ru', phase: 'ready', back: false, signIn: false, engaged: true,
      track: {
        title: 'Песня', artist: 'Группа', playing: true, previous: true, toggle: true, next: true,
        timeline: { position: 0, duration: 240, seek: true }, volume: 0.5, canMute: true,
        shuffle: false, repeat: 'off', favorite: false, liked: false, disliked: false,
      },
    }),
    command: async (_action, ratio) => { ratios.push(ratio); return true; },
    controllable: () => true,
  });
  const command = musicCommandFor('seek', 0.375, 240);
  assert.deepEqual(command, { kind: 'seek', position: 90 });
  assert.ok(command?.kind === 'seek');
  await adapter.execute(command, new AbortController().signal);
  assert.deepEqual(ratios, [0.375]);
});

test('a Spotify pane reports only the switches it really renders', () => {
  const adapter = createSpotifyAdapter({
    site: 'spotify',
    controllable: () => true,
    command: async () => true,
    state: () => ({
      host: 'open.spotify.com', phase: 'ready', back: false, signIn: false,
      track: { title: 'Song', artist: 'Band', playing: true, position: 1, duration: 100, volume: 0.4, muted: false, shuffle: false, repeat: 'off', liked: false },
    }),
  });
  const snapshot = adapter.snapshot();
  assert.ok(snapshot);
  const props = servicePlaybackProps(input({
    source: 'web', capabilities: { declared: adapter.declared, available: new Set(snapshot.capabilities) },
    state: { provider: 'spotify', ...snapshot, revision: 1, at: 1 },
  }));
  assert.equal(props.canToggle, true);
  assert.equal(props.seekable, true);
  assert.equal(props.siteLike?.liked, false);
  assert.equal(props.siteDislike, undefined);
  assert.equal(props.siteFavorite, undefined);
  assert.equal(props.canShuffle, true);
});

test('a web queue control may be present before its mode is readable', () => {
  const adapter = createSpotifyAdapter({
    site: 'spotify',
    controllable: () => true,
    command: async () => 'unconfirmed',
    state: () => ({
      host: 'open.spotify.com', phase: 'ready', back: false, signIn: false,
      track: { title: 'Song', artist: 'Band', playing: true, canShuffle: true, canRepeat: true },
    }),
  });
  const snapshot = adapter.snapshot();
  assert.ok(snapshot);
  const props = servicePlaybackProps(input({ source: 'web',
    capabilities: { declared: adapter.declared, available: new Set(snapshot.capabilities) },
    state: { provider: 'spotify', ...snapshot, revision: 1, at: 1 },
    shuffleKnown: snapshot.shuffle !== undefined, repeatKnown: snapshot.repeat !== undefined,
  }));
  assert.equal(props.canShuffle, true);
  assert.equal(props.canRepeat, true);
  assert.equal(props.shuffleKnown, false);
  assert.equal(props.repeatKnown, false);
});

test('web metadata does not turn a missing transport into clickable controls', () => {
  const adapter = createSpotifyAdapter({
    site: 'spotify',
    controllable: () => true,
    command: async () => 'rejected',
    state: () => ({
      host: 'open.spotify.com', phase: 'ready', back: false, signIn: false,
      track: { title: 'Song', artist: 'Band', playing: true, duration: 80,
        transport: { toggle: false, previous: false, next: true, seek: false } },
    }),
  });
  const snapshot = adapter.snapshot();
  assert.ok(snapshot);
  const props = servicePlaybackProps(input({ source: 'web', duration: 80,
    capabilities: { declared: adapter.declared, available: new Set(snapshot.capabilities) },
  }));
  assert.equal(props.canToggle, false);
  assert.equal(props.hasPrevious, false);
  assert.equal(props.hasNext, true);
  assert.equal(props.seekable, false);
});

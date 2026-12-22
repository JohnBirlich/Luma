import test from 'node:test';
import assert from 'node:assert/strict';
import { PlaybackCoordinator } from '../src/music-control/playback-coordinator';

test('a confirmed paused source can be selected without displacing another audible source', () => {
  const coordinator = new PlaybackCoordinator(async () => true);
  coordinator.update([{ provider: 'local', playing: true }, { provider: 'spotify', playing: false }]);
  assert.equal(coordinator.select('spotify'), false);
  assert.equal(coordinator.owner, 'local');
  coordinator.update([{ provider: 'local', playing: false }, { provider: 'spotify', playing: false }]);
  assert.equal(coordinator.select('spotify'), true);
  assert.equal(coordinator.owner, 'spotify');
  coordinator.update([{ provider: 'local', playing: false }, { provider: 'spotify', playing: false }]);
  assert.equal(coordinator.owner, 'spotify');
  coordinator.update([{ provider: 'local', playing: false }]);
  assert.equal(coordinator.owner, 'local');
  assert.equal(coordinator.select('spotify'), false);
});

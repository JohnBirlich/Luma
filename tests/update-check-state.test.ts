import assert from 'node:assert/strict';
import test from 'node:test';
import { applyUpdateCheck } from '../src/player/update-check-state';

test('a failed release lookup does not erase the last confirmed update or its date', () => {
  const available = applyUpdateCheck({}, { state: 'available', mode: 'manual', version: '2.3.0', bytes: 42, downloadable: true }, 123);
  assert.deepEqual(available, { available: true, lastSuccessfulAt: 123 });
  const offline = applyUpdateCheck(available, { state: 'unavailable', mode: 'manual' }, 456);
  assert.deepEqual(offline, available);
  assert.deepEqual(applyUpdateCheck(offline, { state: 'current', mode: 'manual' }, 789), { available: false, lastSuccessfulAt: 789 });
});

// Probe only binaries in an already unpacked test artifact; never bind or control a media session.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function assertEdgeMediaPackage(appDirectory, { readSession = false } = {}) {
  const helper = join(appDirectory, 'resources', 'audio', 'LumaEdgeMedia.exe');
  const bytes = await readFile(helper);
  assert.ok(bytes.length >= 64 && bytes.readUInt16LE(0) === 0x5a4d, 'Edge helper has a Windows image header');
  const pe = bytes.readUInt32LE(0x3c);
  assert.ok(pe >= 64 && pe + 26 <= bytes.length && bytes.readUInt32LE(pe) === 0x00004550
    && bytes.readUInt16LE(pe + 4) === 0x8664 && bytes.readUInt16LE(pe + 24) === 0x20b,
    'Edge helper is a Windows x64 PE32+ executable');
  assert.equal(process.platform, 'win32');
  if (readSession) {
    assert.ok(process.arch === 'x64' && process.env.GITHUB_ACTIONS === 'true'
      && process.env.RUNNER_ENVIRONMENT === 'github-hosted', 'session reads require a disposable Windows x64 CI runner');
  }
  const probe = spawnSync(helper, [readSession ? '--stdio' : '--self-test'], {
    input: readSession ? 'read -1 -1 0\n' : '', encoding: 'utf8', windowsHide: true,
    timeout: 10_000, maxBuffer: 1_500_000, stdio: ['pipe', 'pipe', 'ignore'],
  });
  assert.ifError(probe.error);
  assert.equal(probe.status, 0, readSession ? 'Edge helper completed a read-only Windows media request' : 'Edge helper self-test');
  if (!readSession) return;
  // Never include stdout in errors/logs: a runner might have an unexpected media session.
  let snapshot;
  try { snapshot = JSON.parse(probe.stdout); } catch { throw new Error('Edge helper did not return one JSON snapshot'); }
  assert.ok(snapshot && typeof snapshot.available === 'boolean' && Number.isSafeInteger(snapshot.revision)
    && typeof snapshot.title === 'string' && typeof snapshot.artist === 'string'
    && Number.isFinite(snapshot.position) && Number.isFinite(snapshot.duration) && snapshot.bound === false,
    'Edge helper returned an unbound playback snapshot without issuing a control command');
}

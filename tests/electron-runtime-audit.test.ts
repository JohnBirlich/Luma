import assert from 'node:assert/strict';
import test from 'node:test';
import { checkElectronReport, readElectronPin } from '../scripts/check-electron-runtime.mjs';

const version = '45.8.1';
const manifest = { devDependencies: { electron: version } };
const lock = { packages: {
  '': { devDependencies: { electron: version } },
  'node_modules/electron': { version },
} };
const report = (findings: Record<string, unknown> = {}) => ({
  auditReportVersion: 2,
  vulnerabilities: findings,
  metadata: { vulnerabilities: { total: Object.keys(findings).length } },
});
const tags = { latest: version, '45-x-y': version };

test('Electron must be pinned exactly and consistently in the manifest and lockfile', () => {
  assert.equal(readElectronPin(manifest, lock), version);
  assert.throws(() => readElectronPin({ devDependencies: { electron: '^45.8.1' } }, lock), /exact stable version/);
  assert.throws(() => readElectronPin(manifest, { packages: {
    ...lock.packages,
    'node_modules/electron': { version: '45.8.0' },
  } }), /exact stable version/);
});

test('Electron’s own advisory fails the gate but unrelated build tool findings do not', () => {
  assert.doesNotThrow(() => checkElectronReport(version, report({ tar: { severity: 'high' } }), tags));
  assert.throws(() => checkElectronReport(version, report({ electron: { severity: 'moderate' } }), tags), /advisory feed reports a finding/);
});

test('missing or failed audit results are not considered clean', () => {
  assert.throws(() => checkElectronReport(version, { error: { code: 'E503' } }, tags), /complete npm audit report/);
  assert.throws(() => checkElectronReport(version, { vulnerabilities: {} }, tags), /complete npm audit report/);
});

test('a stale patch or unsupported Electron major cannot pass on a clean advisory report', () => {
  assert.throws(() => checkElectronReport('45.3.4', report(), tags), /not the current patch on its line/);
  assert.throws(() => checkElectronReport(version, report(), { ...tags, latest: '48.1.0' }), /outside the three supported/);
  assert.throws(() => checkElectronReport(version, report(), { latest: version }), /valid Electron release tags/);
});

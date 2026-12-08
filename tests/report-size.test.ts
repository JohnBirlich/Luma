import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

/**
 * The size report is a CI gate, so its arithmetic and its wording are tested: Setup and
 * Portable are named separately, the sum is shown, and the budget is applied to the largest
 * single file rather than to the pair.
 */

const run = promisify(execFile);
const SCRIPT = fileURLToPath(new URL('../scripts/report-size.mjs', import.meta.url));

interface Result { code: number; output: string }

async function report(root: string, env: Record<string, string> = {}): Promise<Result> {
  try {
    const { stdout, stderr } = await run(process.execPath, [SCRIPT], {
      env: { ...process.env, GITHUB_STEP_SUMMARY: '', LUMA_SIZE_ROOTS: root, LUMA_SIZE_ARTIFACTS: root, ...env },
      maxBuffer: 4 * 1024 * 1024,
    });
    return { code: 0, output: `${stdout}${stderr}` };
  } catch (error) {
    const failure = error as { code?: number; stdout?: string; stderr?: string };
    return { code: failure.code ?? 1, output: `${failure.stdout ?? ''}${failure.stderr ?? ''}` };
  }
}

async function artifacts(files: Record<string, number>) {
  const root = await mkdtemp(join(tmpdir(), 'luma-size-'));
  for (const [name, size] of Object.entries(files)) {
    const path = join(root, name);
    await mkdir(join(path, '..'), { recursive: true });
    await writeFile(path, Buffer.alloc(size, 0x41));
  }
  return root;
}

test('Setup and Portable are named separately, with the sum and the per-artifact budget', async () => {
  const root = await artifacts({ 'Luma-Player-Setup-1.9.1-x64.exe': 3000, 'Luma-Portable-1.9.1-x64.exe': 2000 });
  try {
    const { code, output } = await report(root);
    assert.equal(code, 0, output);
    assert.match(output, /Setup: Luma-Player-Setup-1\.9\.1-x64\.exe/u);
    assert.match(output, /Portable: Luma-Portable-1\.9\.1-x64\.exe/u);
    assert.match(output, /Суммарно: 2 файл\(а\), /u);
    assert.match(output, /Бюджет 240 MB относится к крупнейшему отдельному артефакту: Luma-Player-Setup-1\.9\.1-x64\.exe/u);
    assert.match(output, /В пределах бюджета/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a missing Portable is reported as missing and does not fail the run', async () => {
  const root = await artifacts({ 'Luma-Player-Setup-1.9.1-x64.exe': 1024 });
  try {
    const { code, output } = await report(root);
    assert.equal(code, 0, output);
    assert.match(output, /- Portable: нет/u);
    assert.match(output, /Суммарно: 1 файл/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('the budget is per artifact: a single oversized file fails, two files under it do not', async () => {
  const oversized = await artifacts({ 'Luma-Player-Setup-1.9.1-x64.exe': 4096 });
  const pair = await artifacts({ 'Luma-Player-Setup-1.9.1-x64.exe': 3000, 'Luma-Portable-1.9.1-x64.exe': 3000 });
  try {
    const big = await report(oversized, { LUMA_SIZE_BUDGET_MB: '0.001' });
    assert.equal(big.code, 1, big.output);
    assert.match(big.output, /::error title=Размер сборки::/u);
    // 6000 bytes total in one budget unit of 0.001 MB (~1048 bytes) would fail if the budget
    // were applied to the sum; each artifact alone stays under 0.004 MB.
    const both = await report(pair, { LUMA_SIZE_BUDGET_MB: '0.004' });
    assert.equal(both.code, 0, both.output);
  } finally {
    await rm(oversized, { recursive: true, force: true });
    await rm(pair, { recursive: true, force: true });
  }
});

test('an empty release folder is reported, not treated as an error', async () => {
  const root = await artifacts({});
  try {
    const { code, output } = await report(root);
    assert.equal(code, 0, output);
    assert.match(output, /нет собранных артефактов/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

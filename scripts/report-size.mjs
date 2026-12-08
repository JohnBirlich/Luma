#!/usr/bin/env node
/**
 * Reports what the release consists of, so a size regression is visible in CI instead of
 * being noticed after a user complains about a 300 MB download.
 *
 * The budget applies to the largest single artifact, not to the sum: a user downloads one
 * file, and a second artifact (Portable next to Setup) must not make the check fail.
 * Missing artifacts are reported as missing — a run without them still succeeds, because a
 * size report must not turn into a packaging check.
 *
 * `LUMA_SIZE_ROOTS` (comma separated) points the report at another tree; tests use it.
 */
import { readdir, stat, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

const BUDGET_MB = Number(process.env.LUMA_SIZE_BUDGET_MB ?? 240);
const ROOTS = (process.env.LUMA_SIZE_ROOTS ?? 'dist,dist-electron,release').split(',').map((root) => root.trim()).filter(Boolean);
const ARTIFACT_ROOT = process.env.LUMA_SIZE_ARTIFACTS ?? 'release';
const SKIP = new Set(['node_modules', '.git', 'luma-out']);

async function walk(root, files = []) {
  let entries;
  try { entries = await readdir(root, { withFileTypes: true }); } catch { return files; }
  for (const entry of entries) {
    if (SKIP.has(entry.name)) continue;
    const path = join(root, entry.name);
    if (entry.isDirectory()) { await walk(path, files); continue; }
    if (!entry.isFile()) continue;
    const info = await stat(path);
    files.push({ path, bytes: info.size });
  }
  return files;
}

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const exact = (bytes) => `${bytes.toLocaleString('ru-RU').replace(/\u00a0/gu, ' ')} B`;
const lines = [];
const report = (line) => { lines.push(line); console.log(line); };

report(`# Размер сборки Luma`);

for (const root of ROOTS) {
  const files = await walk(root);
  if (!files.length) { report(`\n## ${root}: пусто`); continue; }
  const total = files.reduce((sum, file) => sum + file.bytes, 0);
  report(`\n## ${root}: ${mb(total)} в ${files.length} файлах`);
  // Group by top-level directory so the report shows where the weight is.
  const groups = new Map();
  for (const file of files) {
    const key = relative(root, file.path).split('/').slice(0, 2).join('/');
    groups.set(key, (groups.get(key) ?? 0) + file.bytes);
  }
  for (const [key, bytes] of [...groups].sort((a, b) => b[1] - a[1]).slice(0, 12)) report(`- ${key}: ${mb(bytes)}`);
  report('Крупнейшие файлы:');
  for (const file of [...files].sort((a, b) => b.bytes - a.bytes).slice(0, 8)) report(`- ${relative(root, file.path)} — ${mb(file.bytes)}`);
}

const artifacts = (await walk(ARTIFACT_ROOT)).filter((file) => /\.(exe|msi|zip)$/i.test(file.path));
const byName = (pattern) => artifacts.filter((file) => pattern.test(file.path));
const setup = byName(/Setup/i);
const portable = byName(/Portable/i);
const other = artifacts.filter((file) => !setup.includes(file) && !portable.includes(file));

report(`\n## Артефакты (${ARTIFACT_ROOT})`);
if (!artifacts.length) {
  report('- нет собранных артефактов: проверка размера пропущена');
} else {
  const list = (files) => files.map((file) => `${file.path.split(/[\\/]/u).pop()} — ${mb(file.bytes)} (${exact(file.bytes)})`);
  report(setup.length ? `- Setup: ${list(setup).join(', ')}` : '- Setup: нет');
  report(portable.length ? `- Portable: ${list(portable).join(', ')}` : '- Portable: нет');
  for (const file of other) report(`- ${list([file]).join('')}`);
  const totalBytes = artifacts.reduce((sum, file) => sum + file.bytes, 0);
  const biggest = artifacts.reduce((max, file) => (file.bytes > max.bytes ? file : max), artifacts[0]);
  report(`Суммарно: ${artifacts.length} файл(а), ${mb(totalBytes)} (${exact(totalBytes)}).`);
  report(`Бюджет ${BUDGET_MB} MB относится к крупнейшему отдельному артефакту: ${biggest.path.split(/[\\/]/u).pop()} — ${mb(biggest.bytes)}.`);
  if (biggest.bytes > BUDGET_MB * 1024 * 1024) {
    report(`::error title=Размер сборки::${biggest.path.split(/[\\/]/u).pop()} занимает ${mb(biggest.bytes)} при бюджете ${BUDGET_MB} MB на один артефакт`);
    process.exitCode = 1;
  } else {
    report(`В пределах бюджета (${(biggest.bytes / 1024 / 1024).toFixed(1)} из ${BUDGET_MB} MB).`);
  }
}

if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`, { flag: 'a' });

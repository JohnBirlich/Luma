#!/usr/bin/env node
// Reports what the release actually consists of, so a size regression is visible in CI
// instead of being noticed after a user complains about a 300 MB download.
import { readdir, stat, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

const BUDGET_MB = Number(process.env.LUMA_SIZE_BUDGET_MB ?? 240);
const ROOTS = ['dist', 'dist-electron', 'release'];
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
    const key = relative(root, file.path).split('/').slice(0, root === 'release' ? 1 : 2).join('/');
    groups.set(key, (groups.get(key) ?? 0) + file.bytes);
  }
  for (const [key, bytes] of [...groups].sort((a, b) => b[1] - a[1]).slice(0, 12)) report(`- ${key}: ${mb(bytes)}`);
  report('Крупнейшие файлы:');
  for (const file of [...files].sort((a, b) => b.bytes - a.bytes).slice(0, 8)) report(`- ${relative(root, file.path)} — ${mb(file.bytes)}`);
}

const artifacts = [...await walk('release')].filter((file) => /\.(exe|msi|zip)$/i.test(file.path));
if (artifacts.length) {
  const biggest = Math.max(...artifacts.map((file) => file.bytes));
  report(`\nАртефакты: ${artifacts.length}, крупнейший ${mb(biggest)}, бюджет ${BUDGET_MB} MB`);
  if (biggest > BUDGET_MB * 1024 * 1024) {
    report(`::error title=Размер сборки::${artifacts.length} артефактов, крупнейший ${mb(biggest)} при бюджете ${BUDGET_MB} MB`);
    process.exitCode = 1;
  }
}

if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`, { flag: 'a' });

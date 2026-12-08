#!/usr/bin/env node
// Fails when a private key, a personal token or a signing profile reaches the build or the
// repository. Runs on the source tree in every check and on the packaged output before publish.
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

const ROOTS = process.argv.slice(2).filter(Boolean);
const TARGETS = ROOTS.length ? ROOTS : ['.'];
const SKIP = new Set(['node_modules', '.git', 'release', 'dist', 'dist-electron', 'dist-native', 'luma-out', '.arena', 'coverage']);
const MAX_BYTES = 4 * 1024 * 1024;
const TEXT = /\.(?:[cm]?[jt]sx?|json|md|ya?ml|css|html|txt|nsh|ps1|yml|py|cpp|h)$/i;
// Only patterns with no legitimate use in this project.
const PATTERNS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/u, 'закрытый ключ'],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/u, 'токен GitHub'],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/u, 'токен GitHub'],
  [/\bsk-[A-Za-z0-9]{20,}/u, 'ключ API'],
  [/\bAKIA[0-9A-Z]{16}\b/u, 'ключ AWS'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/u, 'токен Slack'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/u, 'ключ Google API'],
];

async function walk(root, files = []) {
  let entries;
  try { entries = await readdir(root, { withFileTypes: true }); } catch { return files; }
  for (const entry of entries) {
    if (SKIP.has(entry.name)) continue;
    const path = join(root, entry.name);
    if (entry.isDirectory()) await walk(path, files);
    else if (entry.isFile() && TEXT.test(entry.name)) files.push(path);
  }
  return files;
}

const findings = [];
for (const root of TARGETS) {
  for (const path of await walk(root)) {
    const info = await stat(path);
    if (info.size > MAX_BYTES) continue;
    const text = await readFile(path, 'utf8').catch(() => '');
    for (const [pattern, label] of PATTERNS) if (pattern.test(text)) findings.push(`${path}: ${label}`);
    if (/\.(?:pfx|p12|pem|key)$/i.test(path)) findings.push(`${path}: файл сертификата или ключа`);
  }
}

if (findings.length) {
  for (const finding of findings) console.log(`::error title=Секрет в репозитории::${finding}`);
  process.exitCode = 1;
} else {
  console.log(`Секретов не найдено: ${TARGETS.join(', ')}`);
}

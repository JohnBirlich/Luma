#!/usr/bin/env node
/**
 * Finds key material and credentials before they reach a repository or a build.
 *
 * Two checks that do not depend on each other:
 *  - a key container (`.pem`, `.pfx`, `.p12`, `.key`, …) is reported by its file type alone,
 *    whatever its contents are, so a renamed or binary blob cannot slip through a text filter;
 *  - a text file is sniffed for NUL bytes first and only then matched against known token
 *    shapes; binary payloads are never fed to regular expressions.
 *
 * The packaged `app.asar` is listed and inspected as well: that archive is what ships, and a
 * certificate inside it never appears as a separate file in the release folder.
 *
 * Exit code is non-zero when anything is found, or when an `app.asar` exists but cannot be
 * read — an unreadable archive must not look like a clean scan.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';

const ROOTS = process.argv.slice(2).filter(Boolean);
const TARGETS = ROOTS.length ? ROOTS : ['.'];
// Built output is scanned explicitly (`dist dist-electron release`); a source scan skips it.
const SKIP = new Set(['node_modules', '.git', '.arena', 'coverage', 'luma-out', 'release', 'dist', 'dist-electron', 'dist-native']);
const MAX_BYTES = 8 * 1024 * 1024;
const SNIFF_BYTES = 4096;
const MAX_ASAR_ENTRY_BYTES = 2 * 1024 * 1024;

/** Key containers and signing profiles. A public `.cer`/`.crt` is not a secret, so it is not here. */
const KEY_FILES = /\.(?:pem|pfx|p12|pkcs12|key|jks|keystore|ppk|p8)$/i;
/** Names that only make sense for private material, even without a telling extension. */
const KEY_NAMES = /^(?:id_rsa|id_ed25519|id_ecdsa|private[_-]?key|signing[_-]?key)(?:\.[a-z0-9]+)?$/i;

const TOKENS = [
  [/-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/u, 'закрытый ключ в тексте', 'critical'],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/u, 'токен GitHub', 'error'],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/u, 'токен GitHub', 'error'],
  [/\bsk-[A-Za-z0-9]{20,}/u, 'ключ API', 'error'],
  [/\bAKIA[0-9A-Z]{16}\b/u, 'ключ AWS', 'error'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/u, 'токен Slack', 'error'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/u, 'ключ Google API', 'error'],
];
/** A documented example is not a leaked credential: such matches are reported as skipped. */
const PLACEHOLDER = /(?:example|sample|placeholder|dummy|fake|your[_-]?|changeme|<[^>\s]+>|\bxxx+\b|test[_-]?(?:key|token|secret)|\.\.\.)/iu;

const findings = [];
const unreadable = [];
const report = (severity, where, kind, detail) => findings.push({ severity, where, kind, detail });

async function scanText(where, handler, text) {
  const lines = text.split(/\r?\n/u);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    for (const [pattern, kind, severity] of TOKENS) {
      const match = pattern.exec(line);
      if (!match) continue;
      if (PLACEHOLDER.test(match[0]) || PLACEHOLDER.test(line)) {
        report('info', where, kind, `строка ${index + 1}: похоже на образец, пропущено`);
        continue;
      }
      report(severity, where, kind, `строка ${index + 1}`);
    }
  }
  handler?.();
}

function scanEntryName(where) {
  const name = where.split(/[\\/]/u).pop() ?? where;
  if (KEY_FILES.test(name) || KEY_NAMES.test(name)) report('critical', where, 'файл ключа или сертификата', 'содержимое не анализируется');
}

function isBinary(buffer) {
  const probe = buffer.subarray(0, Math.min(buffer.length, SNIFF_BYTES));
  return probe.includes(0);
}

async function scanFile(path, shown = path) {
  const info = await stat(path).catch(() => undefined);
  if (!info?.isFile()) return { text: false, binary: false };
  const name = shown.split(/[\\/]/u).pop() ?? shown;
  if (KEY_FILES.test(name) || KEY_NAMES.test(name)) {
    report('critical', shown, 'файл ключа или сертификата', 'обнаружен по расширению, содержимое не анализируется');
    return { text: false, binary: true };
  }
  if (info.size > MAX_BYTES) return { text: false, binary: true, huge: true };
  const buffer = await readFile(path).catch(() => undefined);
  if (!buffer) return { text: false, binary: false };
  if (isBinary(buffer)) return { text: false, binary: true };
  await scanText(shown, undefined, buffer.toString('utf8'));
  return { text: true, binary: false };
}

async function walk(root, files = []) {
  let entries;
  try { entries = await readdir(root, { withFileTypes: true }); } catch { return files; }
  for (const entry of entries) {
    if (SKIP.has(entry.name)) continue;
    const path = join(root, entry.name);
    if (entry.isDirectory()) await walk(path, files);
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

async function asarTool() {
  try { return await import('@electron/asar'); } catch { return undefined; }
}

async function scanAsar(archive) {
  const tool = await asarTool();
  if (!tool) {
    report('error', archive, 'app.asar не проверен', 'нужен @electron/asar: архив остался неразобранным');
    return;
  }
  let entries;
  try { entries = tool.listPackage(archive); } catch (error) {
    report('error', archive, 'app.asar не прочитан', String(error?.message ?? error));
    return;
  }
  for (const entry of entries) {
    // `listPackage` builds its paths with the platform separator; the report and the checks
    // below work with `/` so a Windows archive reads the same as a Linux one.
    const inside = entry.replace(/^[\\/]+/u, '').split('\\').join('/');
    if (!inside) continue;
    const where = `${archive}!${inside}`;
    // A key container inside the archive is a finding by name alone.
    if (KEY_FILES.test(inside) || KEY_NAMES.test(inside.split('/').pop() ?? inside)) {
      report('critical', where, 'файл ключа или сертификата в app.asar', 'содержимое не анализируется');
      continue;
    }
    let info;
    try { info = tool.statFile(archive, inside); } catch (error) {
      unreadable.push(`${inside}: ${String(error?.message ?? error).split('\n')[0]}`);
      continue;
    }
    // Directories, files kept outside the archive (`app.asar.unpacked`, which the file walk
    // covers anyway) and oversized entries are not read here.
    if (!info || info.files || info.unpacked === true || typeof info.size !== 'number' || info.size > MAX_ASAR_ENTRY_BYTES) continue;
    let data;
    try { data = tool.extractFile(archive, inside); } catch (error) {
      unreadable.push(`${inside}: ${String(error?.message ?? error).split('\n')[0]}`);
      continue;
    }
    if (!data || data.length === 0 || isBinary(data)) continue;
    await scanText(where, undefined, data.toString('utf8'));
  }
}

const stats = { files: 0, text: 0, binary: 0, asar: 0 };
process.on('uncaughtException', (error) => {
  console.log(`::error title=Сканер секретов::непредвиденная ошибка: ${String(error?.stack ?? error).split('\n').slice(0, 2).join(' ')}`);
  process.exit(1);
});
for (const root of TARGETS) {
  const absolute = resolve(root);
  const files = await walk(absolute);
  for (const path of files) {
    const shown = (path.startsWith(`${resolve('.')}${sep}`) ? relative('.', path) : path).split(sep).join('/');
    if (/\.asar$/i.test(path)) {
      stats.asar += 1;
      await scanAsar(shown);
      continue;
    }
    const result = await scanFile(path, shown);
    stats.files += 1;
    if (result.text) stats.text += 1;
    if (result.binary) stats.binary += 1;
  }
}

const ORDER = { critical: 0, error: 1, info: 2 };
const visible = findings.filter((finding) => finding.severity !== 'info');
const skipped = findings.filter((finding) => finding.severity === 'info');
for (const finding of [...visible, ...skipped].sort((a, b) => ORDER[a.severity] - ORDER[b.severity])) {
  const line = `${finding.severity}: ${finding.where} — ${finding.kind} (${finding.detail})`;
  console.log(finding.severity === 'info' ? line : `::error title=Секрет в сборке::${line}`);
}

if (unreadable.length) {
  // Named, not swallowed: the report says exactly which entries could not be looked into.
  console.log(`::warning title=app.asar::не прочитано записей: ${unreadable.length} — ${unreadable.slice(0, 3).join('; ')}`);
}
console.log(`Проверено файлов: ${stats.files} (текстовых ${stats.text}, двоичных ${stats.binary}); архивов app.asar: ${stats.asar}; не прочитано записей: ${unreadable.length}.`);
if (visible.length) {
  console.log(`Найдено проблем: ${visible.length}.`);
  process.exitCode = 1;
} else {
  console.log(`Секретов не найдено: ${TARGETS.join(', ')}${skipped.length ? ` (пропущено образцов: ${skipped.length})` : ''}.`);
}

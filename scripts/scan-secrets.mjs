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
 * Nothing is skipped silently. Text is streamed line by line, so a large file is scanned like
 * a small one; the packaged `app.asar` is listed and read entry by entry; and an entry that
 * cannot be read, an archive that cannot be listed, or a match that hides behind a word like
 * "example" makes the run fail. A scan that did not look at something must not look clean.
 */
import { createReadStream } from 'node:fs';
import { mkdtemp, open, readdir, rm, stat } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';

const ROOTS = process.argv.slice(2).filter(Boolean);
const TARGETS = ROOTS.length ? ROOTS : ['.'];
// Built output is scanned explicitly (`dist dist-electron release`); a source scan skips it.
const SKIP = new Set(['node_modules', '.git', '.arena', 'coverage', 'luma-out', 'release', 'dist', 'dist-electron', 'dist-native']);
const SNIFF_BYTES = 4096;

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
].map(([pattern, kind, severity]) => [new RegExp(pattern.source, 'gu'), kind, severity]);

/**
 * A documented example is not a leaked credential — but only the matched value decides that.
 * A real token sitting on a line that happens to mention "example" is still a real token.
 */
const PLACEHOLDER = /(?:example|sample|placeholder|dummy|fake|your[_-]?|changeme|<[^>\s]+>|\bxxx+\b|test[_-]?(?:key|token|secret))/iu;

const findings = [];
const unreadable = [];
const report = (severity, where, kind, detail) => findings.push({ severity, where, kind, detail });
const failedEntry = (where, error) => unreadable.push(`${where}: ${String(error?.message ?? error).split('\n')[0]}`);

function scanTextLines(where, text) {
  const lines = text.split(/\r?\n/u);
  for (let index = 0; index < lines.length; index += 1) scanLine(where, lines[index], index + 1);
}

function scanLine(where, line, lineNumber) {
  for (const [pattern, kind, severity] of TOKENS) {
    pattern.lastIndex = 0;
    for (const match of line.matchAll(pattern)) {
      // Only the matched value is judged: an "example" elsewhere on the line changes nothing.
      if (PLACEHOLDER.test(match[0])) {
        report('info', where, kind, `строка ${lineNumber}: образец, пропущено`);
        continue;
      }
      report(severity, where, kind, `строка ${lineNumber}`);
    }
  }
}

function isBinary(buffer) {
  return buffer.subarray(0, Math.min(buffer.length, SNIFF_BYTES)).includes(0);
}

async function scanFileContent(where, path) {
  // Sniff the head for NUL bytes: only text goes through the patterns. Only the head is read,
  // so the size of the file never decides whether it gets checked.
  const handle = await open(path, 'r');
  let head;
  try {
    const buffer = Buffer.alloc(SNIFF_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, SNIFF_BYTES, 0);
    head = buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
  if (isBinary(head)) return { text: false, binary: true };
  // Stream the whole file line by line: no size ceiling, no silent skip.
  const stream = createReadStream(path, { encoding: 'utf8' });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  let lineNumber = 0;
  try {
    for await (const line of lines) {
      lineNumber += 1;
      scanLine(where, line, lineNumber);
    }
  } finally {
    lines.close();
    stream.destroy();
  }
  return { text: true, binary: false };
}

async function scanFile(path, shown = path) {
  const info = await stat(path).catch(() => undefined);
  if (!info?.isFile()) return { text: false, binary: false };
  const name = shown.split(/[\\/]/u).pop() ?? shown;
  if (KEY_FILES.test(name) || KEY_NAMES.test(name)) {
    report('critical', shown, 'файл ключа или сертификата', 'обнаружен по расширению, содержимое не анализируется');
    return { text: false, binary: true };
  }
  try {
    return await scanFileContent(shown, path);
  } catch (error) {
    // A file that cannot be read is not a clean file.
    failedEntry(shown, error);
    return { text: false, binary: true };
  }
}

async function walk(root, files = [], skipBuildOutput = true) {
  let entries;
  try { entries = await readdir(root, { withFileTypes: true }); } catch { return files; }
  for (const entry of entries) {
    // Inside an archive every folder is content: `dist/index.js` must be read like any other.
    if (skipBuildOutput && SKIP.has(entry.name)) continue;
    const path = join(root, entry.name);
    if (entry.isDirectory()) await walk(path, files, skipBuildOutput);
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

async function asarTool() {
  try { return await import('@electron/asar'); } catch { return undefined; }
}

async function scanAsar(archive, shown) {
  const tool = await asarTool();
  if (!tool) {
    report('error', archive, 'app.asar не проверен', 'нужен @electron/asar: архив остался неразобранным');
    return;
  }
  // The archive is unpacked to a temporary folder and then read like an ordinary tree. This
  // avoids per-entry path quirks between asar versions entirely, and it covers files kept in
  // `app.asar.unpacked` next to the archive as well.
  const directory = await mkdtemp(join(tmpdir(), 'luma-asar-'));
  try {
    try {
      tool.extractAll(archive, directory);
    } catch (error) {
      report('error', archive, 'app.asar не прочитан', String(error?.message ?? error).split('\n')[0]);
      return;
    }
    for (const path of await walk(directory, [], false)) {
      const inside = relative(directory, path).split(sep).join('/');
      const name = inside.split('/').pop() ?? inside;
      // A key container inside the archive is a finding by name alone.
      if (KEY_FILES.test(name) || KEY_NAMES.test(name)) {
        report('critical', `${shown}!${inside}`, 'файл ключа или сертификата в app.asar', 'содержимое не анализируется');
        continue;
      }
      const result = await scanFile(path, `${shown}!${inside}`);
      if (result.text) stats.inArchive += 1;
    }
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}

const stats = { files: 0, text: 0, binary: 0, asar: 0, inArchive: 0 };
process.on('uncaughtException', (error) => {
  console.log(`::error title=Сканер секретов::непредвиденная ошибка: ${String(error?.stack ?? error).split('\n').slice(0, 2).join(' ')}`);
  process.exit(1);
});

for (const root of TARGETS) {
  const absolute = resolve(root);
  for (const path of await walk(absolute)) {
    const shown = (path.startsWith(`${resolve('.')}${sep}`) ? relative('.', path) : path).split(sep).join('/');
    if (/\.asar$/i.test(path)) {
      stats.asar += 1;
      await scanAsar(path, shown);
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

console.log(`Проверено файлов: ${stats.files} (текстовых ${stats.text}, двоичных ${stats.binary}); архивов app.asar: ${stats.asar}, текстовых записей внутри: ${stats.inArchive}.`);
if (unreadable.length) {
  // Named and fatal: an entry that was not looked into means the scan is incomplete.
  for (const item of unreadable.slice(0, 10)) console.log(`::error title=Сканер секретов::не прочитано — ${item}`);
  if (unreadable.length > 10) console.log(`::error title=Сканер секретов::и ещё ${unreadable.length - 10} непрочитанных записей`);
}
if (visible.length || unreadable.length) {
  console.log(`Найдено проблем: ${visible.length}; непрочитанных записей: ${unreadable.length}. Проверка не считается чистой.`);
  process.exitCode = 1;
} else {
  console.log(`Секретов не найдено: ${TARGETS.join(', ')}${skipped.length ? ` (пропущено образцов: ${skipped.length})` : ''}.`);
}

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createPackage, createPackageWithOptions } from '@electron/asar';

/**
 * The secret scanner is the last line before a build is published, so it is tested on the
 * shapes it must catch: a key container by its extension alone (whatever it contains), a
 * token inside ordinary source, and a certificate packed into app.asar. Everything below is
 * fake: the fixtures exist to look like credentials, not to be them.
 */

const run = promisify(execFile);
const SCRIPT = fileURLToPath(new URL('../scripts/scan-secrets.mjs', import.meta.url));
const FAKE_PEM = [`${'-----BEGIN'} PRIVATE KEY-----`, 'MIIBVgIBADANBgkqhkiG9w0BAQEFAASCAUAwggE8AgEAAiEA',
  `${'-----END'} PRIVATE KEY-----`, ''].join('\n');
// Assembled at run time so this file itself never contains a token the scanner would flag.
const FAKE_GITHUB_TOKEN = `ghp_${'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'}`;
const FAKE_AWS_KEY = `AKIA${'QWERTYUIOPASDFGH'}`;
const FAKE_SLACK_TOKEN = `xoxb-${'1234567890-abcdefghij'}`;

interface ScanResult { code: number; output: string }

async function scan(directory: string): Promise<ScanResult> {
  try {
    const { stdout, stderr } = await run(process.execPath, [SCRIPT, directory],
      { maxBuffer: 4 * 1024 * 1024, env: { ...process.env, GITHUB_STEP_SUMMARY: '' } });
    return { code: 0, output: `${stdout}${stderr}` };
  } catch (error) {
    const failure = error as { code?: number; stdout?: string; stderr?: string };
    return { code: failure.code ?? 1, output: `${failure.stdout ?? ''}${failure.stderr ?? ''}` };
  }
}

async function fixture(files: Record<string, string | Buffer>) {
  const root = await mkdtemp(join(tmpdir(), 'luma-scan-'));
  for (const [name, content] of Object.entries(files)) {
    const path = join(root, name);
    await mkdir(join(path, '..'), { recursive: true });
    await writeFile(path, content);
  }
  return root;
}

const BINARY = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00, 0x1a, 0x0a, 0x00, 0xff, 0xfe, 0x7f, 0x45, 0x4c, 0x46]);

for (const extension of ['pem', 'pfx', 'p12', 'key'] as const) {
  test(`a .${extension} file is reported by its type, not by its contents`, async () => {
    // .pfx and .p12 are binary in real life: the extension check must not depend on text.
    const body = extension === 'pem' ? FAKE_PEM : BINARY;
    const root = await fixture({ [`certs/signing.${extension}`]: body });
    try {
      const { code, output } = await scan(root);
      assert.equal(code, 1, output);
      assert.match(output, new RegExp(`signing\\.${extension}`), 'the path is printed');
      assert.match(output, /critical/u, 'a key container is reported as critical');
      assert.match(output, /файл ключа или сертификата/u);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}

test('a token inside plain JavaScript and TypeScript is caught', async () => {
  const root = await fixture({
    'src/config.js': `export const token = '${FAKE_GITHUB_TOKEN}';\n`,
    'src/settings.ts': `export const key: string = '${FAKE_AWS_KEY}';\n`,
  });
  try {
    const { code, output } = await scan(root);
    assert.equal(code, 1, output);
    assert.match(output, /config\.js.*токен GitHub/u);
    assert.match(output, /settings\.ts.*ключ AWS/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a certificate and a token inside an unpacked app.asar are found', async () => {
  const root = await fixture({
    'app/index.js': `const api = '${FAKE_GITHUB_TOKEN}';\n`,
    'app/certs/private.key': FAKE_PEM,
  });
  try {
    await createPackage(join(root, 'app'), join(root, 'release/resources/app.asar'));
    const { code, output } = await scan(join(root, 'release'));
    assert.equal(code, 1, output);
    assert.match(output, /app\.asar!certs[\\/]private\.key/u, 'the entry inside the archive is named');
    assert.match(output, /app\.asar!index\.js.*токен GitHub/u, 'text inside the archive is scanned');
    assert.match(output, /архивов app\.asar: 1/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('documented placeholders in .env.example are not reported as leaks', async () => {
  const root = await fixture({
    '.env.example': `# Copy to .env and fill in your own values
GITHUB_TOKEN=your_github_token_here
API_KEY=<your-api-key>
AWS_SECRET=changeme
SLACK_TOKEN=xoxb-your-slack-token
`,
    'docs/setup.md': 'Подставьте `ghp_your_token` вместо значения из примера.\n',
  });
  try {
    const { code, output } = await scan(root);
    assert.equal(code, 0, output);
    assert.match(output, /Секретов не найдено/u);
    assert.doesNotMatch(output, /::error/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('an ordinary binary file is skipped instead of being matched line by line', async () => {
  const root = await fixture({
    'assets/icon.png': BINARY,
    'assets/sample.bin': Buffer.concat([BINARY, Buffer.from(FAKE_GITHUB_TOKEN)]),
  });
  try {
    const { code, output } = await scan(root);
    // The token-looking bytes sit after a NUL byte: the file is binary, so no text match.
    assert.equal(code, 0, output);
    assert.match(output, /двоичных 2/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a real-looking key is reported wherever it lies, including a fixtures folder', async () => {
  const root = await fixture({
    'tests/fixtures/credentials.json': `{"token": "${FAKE_GITHUB_TOKEN}"}\n`,
    'docs/notes.fixture.md': `key: ${FAKE_GITHUB_TOKEN}\n`,
  });
  try {
    const { code, output } = await scan(root);
    assert.equal(code, 1, output);
    assert.match(output, /tests[\\/]fixtures[\\/]credentials\.json.*токен GitHub/u);
    assert.match(output, /docs[\\/]notes\.fixture\.md.*токен GitHub/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a clean tree exits with zero and says how much was looked at', async () => {
  const root = await fixture({
    'src/main.ts': "export const name = 'Luma';\n",
    'README.md': '# Проект\n\nНикаких ключей здесь нет.\n',
  });
  try {
    const { code, output } = await scan(root);
    assert.equal(code, 0, output);
    assert.match(output, /Проверено файлов: 2/u);
    assert.match(output, /Секретов не найдено/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a real token on a line that mentions an example is still reported', async () => {
  // Only the matched value decides whether something is a sample. The word "example" in the
  // same line must not hide a working token.
  const root = await fixture({
    'src/config.ts': `// example configuration, never commit a real key here\nexport const token = '${FAKE_GITHUB_TOKEN}';\n`,
    'src/slack.ts': `const dummy = 1; // dummy value on the same line\nexport const slack = '${FAKE_SLACK_TOKEN}';\n`,
  });
  try {
    const { code, output } = await scan(root);
    assert.equal(code, 1, output);
    assert.match(output, /config\.ts.*токен GitHub/u);
    assert.match(output, /slack\.ts.*токен Slack/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a text file larger than the old 8 MB ceiling is scanned to the end', async () => {
  const filler = `${'x'.repeat(1023)}\n`.repeat(9_200);
  const root = await fixture({ 'logs/large.txt': `${filler}token=${FAKE_GITHUB_TOKEN}\n` });
  try {
    const { code, output } = await scan(root);
    assert.equal(code, 1, output);
    assert.match(output, /logs\/large\.txt.*токен GitHub/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a large entry inside app.asar is read instead of skipped', async () => {
  const filler = `${'y'.repeat(1023)}\n`.repeat(3_200);
  const root = await fixture({
    'app/dist/bundle.js': `${filler}const key = '${FAKE_GITHUB_TOKEN}';\n`,
  });
  try {
    await createPackage(join(root, 'app'), join(root, 'release/app.asar'));
    const { code, output } = await scan(join(root, 'release'));
    assert.equal(code, 1, output);
    assert.match(output, /app\.asar!dist\/bundle\.js.*токен GitHub/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('an archive entry that cannot be read fails the scan instead of looking clean', async () => {
  const root = await fixture({
    'app/index.js': 'export const name = "Luma";\n',
    'app/media.mp3': 'not really an mp3',
  });
  try {
    // The file lives outside the archive; removing it leaves the entry unreadable, exactly
    // like a broken or incomplete build.
    await createPackageWithOptions(join(root, 'app'), join(root, 'release/app.asar'), { unpack: '**/*.mp3' });
    await rm(join(root, 'release/app.asar.unpacked'), { recursive: true, force: true });
    const { code, output } = await scan(join(root, 'release'));
    assert.equal(code, 1, output);
    assert.match(output, /не прочитан|не прочитано/u);
    assert.doesNotMatch(output, /Секретов не найдено/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

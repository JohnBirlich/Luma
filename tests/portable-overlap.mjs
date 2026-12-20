// Read-only playback smoke for the real, double-launched Portable artifact; no installer or registry changes.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { APP_PROFILE_DIR } from '../dist-electron/src/shared/app-info.js';
import { portableName } from '../dist-electron/src/shared/release-updates.js';

assert.equal(process.platform, 'win32');
const root = fileURLToPath(new URL('../', import.meta.url));
const parent = await realpath(tmpdir());
const folder = await mkdtemp(join(parent, 'luma-portable-overlap-'));
const roaming = join(folder, 'roaming');
const temp = join(folder, 'temp');
const profile = join(roaming, APP_PROFILE_DIR);
const tracked = [];
let browserClose;

async function poll(label, fn, ms = 65_000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { const result = await fn(); if (result) return result; } catch (error) { last = error; }
    await delay(150);
  }
  throw new Error('Timed out: ' + label + (last ? ' (' + last.message + ')' : ''));
}

function launch(exe, args = []) {
  const env = { ...process.env, APPDATA: roaming, TEMP: temp, TMP: temp };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.LUMA_DEV_SERVER_URL;
  const child = spawn(exe, args, { env, cwd: folder, windowsHide: true, stdio: 'ignore' });
  tracked.push(child);
  const completed = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => resolve(code));
  });
  completed.catch(() => {});
  return { child, completed };
}

async function devtools(wsUrl, method, params = {}) {
  const ws = new WebSocket(wsUrl);
  const reply = new Promise((resolve, reject) => {
    ws.addEventListener('open', () => ws.send(JSON.stringify({ id: 1, method, params })), { once: true });
    ws.addEventListener('message', (event) => {
      const answer = JSON.parse(event.data);
      if (answer.id === 1) answer.error ? reject(new Error(answer.error.message)) : resolve(answer.result);
    });
    ws.addEventListener('error', () => reject(new Error('DevTools connection failed')), { once: true });
  });
  const ctl = new AbortController();
  try {
    return await Promise.race([reply, delay(12_000, undefined, { signal: ctl.signal }).then(() => { throw new Error(method + ' timeout'); })]);
  } finally { ctl.abort(); ws.close(); }
}

try {
  await mkdir(profile, { recursive: true }); await mkdir(temp);
  const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const output = join(root, process.env.LUMA_PORTABLE_TEST_OUTPUT === 'release-candidate' ? 'release-candidate' : 'release');
  const artifact = join(output, portableName(version));
  const unpacked = join(output, 'win-unpacked', 'resources', 'app.asar');
  assert.ok((await readFile(unpacked)).includes(Buffer.from('luma-portable-profile')),
    'refuse to run a package built without isolated Portable profile support');
  const profileArg = '--luma-portable-profile=' + profile;
  await stat(artifact);
  const first = launch(artifact, [profileArg, '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', '--autoplay-policy=no-user-gesture-required', '--mute-audio']);
  const port = await poll('debug port in isolated profile', async () => {
    const value = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/)[0]);
    return Number.isInteger(value) && value > 0 && value;
  });
  const list = 'http://127.0.0.1:' + port + '/json/';
  const chrome = await (await fetch(list + 'version')).json();
  assert.ok(chrome.webSocketDebuggerUrl.startsWith('ws://127.0.0.1:'));
  browserClose = () => devtools(chrome.webSocketDebuggerUrl, 'Browser.close');
  const target = await poll('production window', async () => (await (await fetch(list + 'list')).json()).find(x => x.url.startsWith('luma://app/')));
  const names = ['afterimage', 'low-tide'];
  const evalPage = (expression) => devtools(target.webSocketDebuggerUrl, 'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  async function demos(stage) {
    const result = await evalPage("(async () => { const out = []; for (const name of " + JSON.stringify(names) + ") { const a = new Audio('/demo/' + name + '.mp3'); a.muted = true; out.push(await new Promise(resolve => { const done = () => { a.pause(); resolve({ time: a.currentTime, duration: a.duration, error: a.error?.code ?? 0 }); }; const t = setTimeout(done, 3500); a.addEventListener('error', () => { clearTimeout(t); done(); }, { once: true }); a.ontimeupdate = () => { if (a.currentTime > .25) { a.ontimeupdate = null; clearTimeout(t); done(); } }; a.play().catch(() => { clearTimeout(t); done(); }); })); } return out; })()");
    assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails));
    assert.deepEqual(result.result.value.map(({ error }) => error), [0, 0], stage + ': both demos load without media errors');
    assert.ok(result.result.value.every(x => x.time > .25 && x.duration > 20), stage + ': audio decodes and plays');
    console.log(stage + ': both demo MP3s decode and advance');
  }
  async function demoDirectories() {
    return await readdir(temp, { withFileTypes: true, recursive: true }).then(entries => entries
      .filter(e => e.isFile() && e.name === 'afterimage.mp3').map(e => e.parentPath));
  }
  await demos('before relaunch');
  const original = await poll('first extracted demos', async () => (await demoDirectories())[0]);
  const second = launch(artifact, [profileArg, '--mute-audio']);
  const secondRoot = poll('second launcher extracts to a different directory', async () => (await demoDirectories()).find(x => x !== original));
  const exit = poll('second launcher exits', () => second.child.exitCode !== null && String(second.child.exitCode));
  const result = await Promise.allSettled([secondRoot, exit]);
  await demos('after relaunch');
  assert.deepEqual(result.map(x => x.status), ['fulfilled', 'fulfilled']);
  assert.equal(result[1].value, '0', 'second process hands off and exits cleanly');
  assert.equal(first.child.exitCode, null, 'the first process remains running');
  await stat(join(original, 'afterimage.mp3'));
  await stat(join(original, 'low-tide.mp3'));
  console.log('Portable overlap: distinct extraction paths, shared isolated profile, first player stays healthy.');
} finally {
  if (browserClose) {
    await browserClose().catch(() => {});
    await delay(500);
  }
  for (const child of tracked.reverse()) {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      try { execFileSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 5000 }); } catch {}
    }
  }
  const rel = relative(parent, await realpath(folder));
  assert.ok(rel.startsWith('luma-portable-overlap-') && !rel.includes(sep) && dirname(await realpath(folder)) === parent);
  await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
}

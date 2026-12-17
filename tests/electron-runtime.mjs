// Run with Electron after `npm run build` on Windows: `npm run test:runtime`.
//
// `tests/electron-hardening.test.ts` reads the source and checks that the switches are still
// there. This file checks the same properties on the running application: what Electron
// actually applied to the window, what the renderer can reach, and what happens when another
// page tries to use the bridge. Static tests cannot see any of that.
//
// The checks must not be awaited at the top level: with an ES module entry point Electron
// finishes evaluating the module graph before it emits `ready`, so a top-level `await` on
// `app.whenReady()` deadlocks and the window is never created.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, session } from 'electron';
import { APP_PROFILE_DIR } from '../dist-electron/src/shared/app-info.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const profile = await mkdtemp(join(tmpdir(), 'luma-runtime-'));
app.setAppPath(root);
app.setPath('appData', profile);
app.disableHardwareAcceleration();
delete process.env.LUMA_DEV_SERVER_URL;
delete process.env.LUMA_LASTFM_API_KEY;
delete process.env.LUMA_LASTFM_SECRET;

const phase = (name) => console.log(`::notice title=Electron runtime::${name}`);
// Nothing here may wait forever: a hung check would hold the CI job until its timeout and
// hide which step stopped answering.
const withTimeout = (promise, ms, label) => Promise.race([
  promise,
  delay(ms).then(() => { throw new Error(`${label}: no answer in ${ms} ms`); }),
]);
const watchdog = setTimeout(() => {
  console.log('::error title=Electron runtime::watchdog — проверки не завершились за 210 000 мс');
  app.exit(3);
}, 210_000);
app.on('will-quit', () => console.log('::error title=Electron runtime::приложение завершилось до проверок'));

const checks = [];
async function check(name, run) {
  try {
    await run();
    checks.push({ name, ok: true });
    console.log(`ok - ${name}`);
  } catch (error) {
    const message = String(error && error.message ? error.message : error).split('\n')[0];
    checks.push({ name, ok: false, error: message });
    console.log(`not ok - ${name}`);
    console.log(`  ${message}`);
    // Also an annotation: it stays readable in the pull request even when the runner log is not.
    console.log(`::error title=Electron runtime::${name} — ${message}`);
  }
}

async function waitFor(label, probe, timeout = 60_000) {
  const start = Date.now();
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() - start > timeout) throw new Error(`${label}: did not appear in ${timeout} ms`);
    await delay(250);
  }
}

let foreign;

async function inspect() {
  phase('приложение готово');
  assert.equal(app.hasSingleInstanceLock(), true, 'the app could not take the single-instance lock');
  const window = await waitFor('application window', () => BrowserWindow.getAllWindows()[0]);
  const contents = window.webContents;
  contents.setAudioMuted(true);
  await waitFor('application page', () => contents.getURL().startsWith('luma://app/'));
  const run = (script, ms = 15_000) => withTimeout(contents.executeJavaScript(script, true), ms, 'executeJavaScript');

  await check('the source-built desktop app uses its development profile without a Vite server', () => {
    assert.equal(app.isPackaged, false);
    assert.equal(app.getPath('userData'), join(profile, `${APP_PROFILE_DIR} Dev`));
  });

  await check('the window was created with sandbox, isolated context and no Node in the renderer', () => {
    const preferences = contents.getLastWebPreferences();
    assert.equal(preferences.contextIsolation, true, 'contextIsolation must be on');
    assert.equal(preferences.nodeIntegration, false, 'nodeIntegration must be off');
    assert.equal(preferences.sandbox, true, 'sandbox must be on');
    assert.notEqual(preferences.nodeIntegrationInSubFrames, true, 'subframes must not get Node');
    assert.notEqual(preferences.webviewTag, true, 'webview tag must stay disabled');
    // `preload` is reported by most Electron versions; when it is not, the bridge check below
    // proves the preload ran. What must never happen is Node in the renderer.
    if (preferences.preload !== undefined) {
      assert.match(String(preferences.preload), /preload\.cjs$/u, 'the app uses its own preload');
    }
  });

  await check('the renderer cannot reach Node, but the bridge is there', async () => {
    const answer = await run(`({
      luma: typeof window.luma,
      require: typeof window.require,
      process: typeof window.process,
      module: typeof window.module,
    })`);
    assert.equal(answer.luma, 'object', 'the preload exposes window.luma');
    for (const name of ['require', 'process', 'module']) {
      assert.equal(answer[name], 'undefined', `window.${name} must not exist in the renderer`);
    }
  });

  await check('the app runs in its own session, not in a service partition', () => {
    assert.equal(contents.session, session.defaultSession, 'the app window keeps the default session');
  });

  phase('окно и рендерер проверены');

  await check('a navigation started by the page away from the app is refused', async () => {
    // The guard covers navigations the page (or a clicked link) starts. A call from the main
    // process is the app itself and stays possible on purpose — reload uses it.
    const before = contents.getURL();
    await run(`(() => { try { location.href = 'https://example.com/'; } catch (error) { /* blocked */ } return true; })()`);
    await delay(1_500);
    assert.equal(contents.getURL(), before, `the page stayed on ${before}, not ${contents.getURL()}`);
    assert.equal(contents.getURL().startsWith('luma://app/'), true, 'the app page is still loaded');
  });

  await check('window.open does not open anything', async () => {
    const opened = await run("(() => { const handle = window.open('https://example.com/', '_blank'); return handle === null; })()");
    await delay(500);
    assert.equal(opened, true, 'window.open returns null');
    assert.equal(BrowserWindow.getAllWindows().length, 1, 'no second window was created');
  });

  phase('навигация и popup проверены');

  await check('a foreign page with the same preload cannot use the bridge', async () => {
    foreign = new BrowserWindow({
      show: false,
      webPreferences: {
        preload: join(root, 'dist-electron', 'electron', 'preload.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    await withTimeout(foreign.loadURL('data:text/html,<html><body>not luma</body></html>'), 20_000, 'foreign loadURL');
    const answer = await withTimeout(foreign.webContents.executeJavaScript(`(async () => {
      try {
        const value = await window.luma.getTracks();
        return { ok: true, size: Array.isArray(value) ? value.length : 'not an array' };
      } catch (error) {
        return { ok: false, error: String(error) };
      }
    })()`, true), 20_000, 'foreign executeJavaScript');
    assert.equal(answer.ok, false, `the call must be refused, got ${JSON.stringify(answer)}`);
    assert.match(String(answer.error), /Error|denied|sender/iu);
  });

  await check('a subframe has no bridge at all', async () => {
    // No fallback result: if the frame never loads, the promise rejects and the check fails.
    // A check that passes when nothing happened would confirm nothing.
    const answer = await run(`new Promise((resolve, reject) => {
      const frame = document.createElement('iframe');
      const timer = setTimeout(() => reject(new Error('the iframe never loaded')), 5000);
      frame.srcdoc = '<html><body>frame</body></html>';
      frame.onload = () => {
        clearTimeout(timer);
        const view = frame.contentWindow;
        resolve({
          document: view ? Boolean(view.document) : false,
          bridge: view ? typeof view.luma : 'no-frame',
          require: view ? typeof view.require : 'no-frame',
        });
        frame.remove();
      };
      document.body.appendChild(frame);
    })`, 20_000);
    if (answer.bridge === 'no-frame') {
      // A policy that forbids frames leaves no document at all — nothing can run inside it.
      assert.equal(answer.document, false, 'a frame without a document must not be reported as loaded');
      return;
    }
    assert.equal(answer.document, true, 'the frame document exists, so the check really ran');
    assert.equal(answer.bridge, 'undefined', 'a subframe must not get window.luma');
    assert.equal(answer.require, 'undefined', 'a subframe must not get require');
  });

  await check('the IPC surface still answers the real page', async () => {
    const info = await run('window.luma.getAppInfo()');
    assert.ok(info && typeof info === 'object', 'the app page can call its own bridge');
  });
}

let ended = false;
async function finish(error) {
  if (ended) return;
  ended = true;
  if (error) {
    const message = String(error && error.message ? error.message : error).split('\n')[0];
    checks.push({ name: 'boot', ok: false, error: message });
    console.log(`::error title=Electron runtime::boot — ${message}`);
    console.log(`not ok - boot`);
    console.log(`  ${message}`);
  }
  const failed = checks.filter((entry) => !entry.ok);
  console.log(`\n# pass ${checks.length - failed.length}\n# fail ${failed.length}`);
  clearTimeout(watchdog);
  try { foreign?.destroy(); } catch { /* already gone */ }
  // The profile stays locked while Electron holds it, so removing it is best effort; the
  // process must exit either way.
  await rm(profile, { recursive: true, force: true }).catch(() => {});
  setTimeout(() => process.exit(failed.length ? 1 : 0), 5_000).unref();
  app.exit(failed.length ? 1 : 0);
}

// The import itself does not need `ready`, so it may be awaited. Everything after it must not be.
phase('загрузка главного процесса');
await withTimeout(import('../dist-electron/electron/main.js'), 90_000, 'import main.js');
// `app.whenReady()` is not awaited at the top level; see the note at the top of the file.
let bootFailure;
void app.whenReady()
  .then(inspect)
  .catch((error) => { bootFailure = error; })
  .then(() => finish(bootFailure));

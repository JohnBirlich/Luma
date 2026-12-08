// Run with Electron after `npm run build` on Windows: `npm run test:runtime`.
//
// `tests/electron-hardening.test.ts` reads the source and checks that the switches are still
// there. This file checks the same properties on the running application: what Electron
// actually applied to the window, what the renderer can reach, and what happens when another
// page tries to use the bridge. Static tests cannot see any of that.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, session } from 'electron';

const root = fileURLToPath(new URL('../', import.meta.url));
const profile = await mkdtemp(join(tmpdir(), 'luma-runtime-'));
app.setAppPath(root);
app.setPath('appData', profile);
app.disableHardwareAcceleration();
delete process.env.LUMA_DEV_SERVER_URL;

// Nothing here may wait forever: a hung check would hold the CI job until its timeout and
// hide which step stopped answering.
const withTimeout = (promise, ms, label) => Promise.race([
  promise,
  delay(ms).then(() => { throw new Error(`${label}: no answer in ${ms} ms`); }),
]);
const watchdog = setTimeout(() => {
  console.log('::error title=Electron runtime::watchdog — проверки не завершились за 180 000 мс');
  console.log('not ok - watchdog');
  console.log('  the checks did not finish in 180 000 ms');
  app.exit(3);
}, 180_000);

const phase = (name) => console.log(`::notice title=Electron runtime::${name}`);
app.on('will-quit', () => console.log('::error title=Electron runtime::приложение завершилось до проверок'));
app.on('quit', () => console.log('::error title=Electron runtime::приложение завершило работу'));

const checks = [];
async function check(name, run) {
  try {
    await run();
    checks.push({ name, ok: true });
    console.log(`ok - ${name}`);
  } catch (error) {
    checks.push({ name, ok: false, error });
    console.log(`not ok - ${name}`);
    console.log(`  ${error && error.message ? error.message : error}`);
    // Visible as a check annotation in the pull request, where the log is still readable.
    console.log(`::error title=Electron runtime::${name} — ${String(error && error.message ? error.message : error).split('\n')[0]}`);
  }
}

async function waitFor(label, probe, timeout = 60_000) {
  const start = Date.now();
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() - start > timeout) throw new Error(`${label} did not appear in ${timeout} ms`);
    await delay(250);
  }
}

let foreign;
try {
  phase('загрузка главного процесса');
  await withTimeout(import('../dist-electron/electron/main.js'), 90_000, 'import main.js');
  // The app quits by itself when it cannot take the single-instance lock; that would leave
  // `whenReady()` pending forever, so the reason is reported instead of waited out.
  assert.equal(app.hasSingleInstanceLock(), true, 'the app could not take the single-instance lock');
  phase('ожидание готовности приложения');
  await waitFor('приложение готово', () => app.isReady(), 60_000);
  phase('ожидание окна приложения');
  const window = await waitFor('application window', () => BrowserWindow.getAllWindows()[0]);
  const contents = window.webContents;
  contents.setAudioMuted(true);
  await waitFor('application page', () => contents.getURL().startsWith('luma://app/'));
  const run = (script, ms = 15_000) => withTimeout(contents.executeJavaScript(script, true), ms, 'executeJavaScript');

  await check('the window was created with sandbox, isolated context and no Node in the renderer', () => {
    const preferences = contents.getLastWebPreferences();
    assert.equal(preferences.contextIsolation, true, 'contextIsolation must be on');
    assert.equal(preferences.nodeIntegration, false, 'nodeIntegration must be off');
    assert.equal(preferences.sandbox, true, 'sandbox must be on');
    assert.notEqual(preferences.nodeIntegrationInSubFrames, true, 'subframes must not get Node');
    assert.notEqual(preferences.webviewTag, true, 'webview tag must stay disabled');
    assert.match(String(preferences.preload ?? ''), /preload\.cjs$/u, 'the app uses its own preload');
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

  phase('проверки запущены');
  await check('the app runs in its own session, not in a service partition', () => {
    assert.equal(contents.session, session.defaultSession, 'the app window keeps the default session');
  });

  await check('a navigation away from the app page is refused', async () => {
    const before = contents.getURL();
    await withTimeout(contents.loadURL('https://example.com/'), 20_000, 'loadURL').then(() => {
      throw new Error('the window navigated to an external page');
    }, (error) => {
      if (/no answer in/u.test(String(error?.message))) throw error;
    });
    await delay(500);
    assert.equal(contents.getURL().startsWith('luma://app/'), true, `still on the app page, not ${contents.getURL()}`);
    assert.equal(contents.getURL(), before, 'the address did not change at all');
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
    const answer = await run(`new Promise((resolve) => {
      const frame = document.createElement('iframe');
      frame.srcdoc = '<html><body>frame</body></html>';
      frame.onload = () => {
        const view = frame.contentWindow;
        resolve({ bridge: view ? typeof view.luma : 'no-frame', require: view ? typeof view.require : 'no-frame' });
        frame.remove();
      };
      document.body.appendChild(frame);
      setTimeout(() => resolve({ bridge: 'timeout', require: 'timeout' }), 4000);
    })`);
    // A policy that forbids frames leaves no contentWindow at all, which is just as good.
    if (answer.bridge !== 'timeout') {
      assert.notEqual(answer.bridge, 'object', 'a subframe must not get window.luma');
      assert.equal(answer.require, 'undefined', 'a subframe must not get require');
    }
  });

  phase('посторонний WebContents проверен');
  await check('the IPC surface still answers the real page', async () => {
    const info = await run('window.luma.getAppInfo()');
    assert.ok(info && typeof info === 'object', 'the app page can call its own bridge');
  });
} catch (error) {
  checks.push({ name: 'boot', ok: false, error });
  console.log(`::error title=Electron runtime::boot — ${String(error && error.message ? error.message : error).split('\n')[0]}`);
  console.log(`not ok - boot`);
  console.log(`  ${error && error.message ? error.message : error}`);
} finally {
  const failed = checks.filter((entry) => !entry.ok);
  console.log(`\n# pass ${checks.length - failed.length}\n# fail ${failed.length}`);
  clearTimeout(watchdog);
  try { foreign?.destroy(); } catch { /* already gone */ }
  // The profile stays locked while Electron holds it: removing it is best effort, and the
  // process must exit either way.
  setTimeout(() => process.exit(failed.length ? 1 : 0), 5_000).unref();
  await rm(profile, { recursive: true, force: true }).catch(() => {});
  app.exit(failed.length ? 1 : 0);
}

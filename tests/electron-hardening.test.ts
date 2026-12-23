import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isGeniusPage } from '../src/shared/genius.js';
import { isLrcRedPage } from '../src/shared/lyrics-lrcred.js';
import { isNeteaseSongPage } from '../src/shared/lyrics-netease.js';
import { isAppPage } from '../electron/app-page.js';

/**
 * Guard rails for the Electron half. These are source checks on purpose: they do not
 * prove an implementation is correct, they make a regression loud. The real behaviour is
 * covered by the Windows smoke test, which drives the packaged application.
 */

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const MAIN = source('electron/main.ts');
const PROVIDERS = source('electron/provider-ipc.ts');
const PROTOCOL = source('electron/protocol.ts');
const WEB_SITE = source('electron/web-site.ts');
const VK_SITE = source('electron/vk-site.ts');

/** Every IPC entry point, with the text of the handler that follows it. */
function handlers(text: string) {
  const found: { name: string; body: string }[] = [];
  for (const match of text.matchAll(/ipcMain\.(handle|on)\(\s*'([^']+)'/g)) {
    const start = match.index ?? 0;
    const rest = text.slice(start);
    // Cut at the next registration: one handler per entry point.
    const next = rest.slice(1).search(/ipcMain\.(handle|on)\(/);
    found.push({ name: match[2], body: next < 0 ? rest : rest.slice(0, next + 1) });
  }
  return found;
}

test('every IPC handler validates the sender before it does anything', () => {
  const all = [...handlers(MAIN), ...handlers(PROVIDERS)];
  assert.ok(all.length > 60, `expected the full IPC surface, found ${all.length}`);
  for (const { name, body } of all) {
    const first = body.slice(0, 400);
    assert.match(first, /(?:appWindow|verify|canUpdate)\(event\)/u,
      `${name} must check the sender, the main frame and the page before acting`);
  }
});

test('the app window keeps the hardening switches', () => {
  const window = MAIN.slice(MAIN.indexOf('new BrowserWindow'));
  const preferences = window.slice(0, window.indexOf('});'));
  assert.match(preferences, /contextIsolation:\s*true/u);
  assert.match(preferences, /nodeIntegration:\s*false/u);
  assert.match(preferences, /sandbox:\s*true/u);
  assert.match(preferences, /nodeIntegrationInSubFrames:\s*false/u);
  // Nothing may silently re-enable the bridge for remote content.
  assert.doesNotMatch(MAIN, /webviewTag:\s*true|nodeIntegration:\s*true|contextIsolation:\s*false|sandbox:\s*false/u);
  for (const guest of [WEB_SITE, VK_SITE]) {
    assert.match(guest, /contextIsolation:\s*true/u);
    assert.match(guest, /nodeIntegration:\s*false/u);
    assert.match(guest, /sandbox:\s*true/u);
    assert.doesNotMatch(guest, /nodeIntegration:\s*true|contextIsolation:\s*false|sandbox:\s*false/u);
    assert.match(guest, /partition:|session:\s*this\.partition\((?:site)?\)/u, 'each service keeps its own session');
    // Third-party panes never get capture: no microphone, no camera, no screen.
    assert.doesNotMatch(guest, /permission === 'media'/u, 'a service page must not be granted capture');
  }
  // The web panes keep fullscreen and copying a link, nothing else.
  assert.match(WEB_SITE, /setPermissionRequestHandler/u);
  assert.match(WEB_SITE, /permission === 'fullscreen'/u);
  assert.match(WEB_SITE, /setDevicePermissionHandler\(\(\) => false\)/u);
  assert.match(WEB_SITE, /setDisplayMediaRequestHandler\(\(_request, callback\) => callback\(\{\}\)\)/u);
  // VK denies every permission, including fullscreen.
  assert.match(VK_SITE, /setPermissionRequestHandler\(\(_contents, _permission, reply\) => reply\(false\)\)/u);
  assert.match(VK_SITE, /setPermissionCheckHandler\(\(\) => false\)/u);
});

test('a silent service page cannot turn into an unbounded polling loop', () => {
  // The warning is a message, not a retry: the poller has one reader, a timeout per read and
  // a shutdown path, so a page that never answers costs a fixed poll and nothing more.
  assert.match(WEB_SITE, /guest\.reading \|\|/u, 'only one probe runs at a time');
  assert.match(WEB_SITE, /guest\.reading = true/u);
  assert.match(WEB_SITE, /Promise\.race\(/u, 'every probe has a deadline');
  assert.match(WEB_SITE, /guest\.poll = setInterval\(/u);
  assert.match(WEB_SITE, /clearInterval\(guest\.poll\)/u, 'the poller is stopped with the pane');
});

test('navigation and new windows stay closed to the guests', () => {
  assert.match(MAIN, /setWindowOpenHandler\(\(\)\s*=>\s*\(\{\s*action:\s*'deny'\s*\}\)\)/u);
  assert.match(MAIN, /will-frame-navigate/u);
  assert.match(MAIN, /will-redirect/u);
  assert.match(MAIN, /will-attach-webview', \(event\) => event\.preventDefault\(\)/u);
  // A guest may leave its own service only through the address bar of the panel.
  assert.match(WEB_SITE, /will-navigate/u);
  assert.match(MAIN, /if \(!event\.isMainFrame \|\| !isAppPage\(event\.url\)\) event\.preventDefault\(\)/u);
  // A guest may only be created for a known service.
  assert.match(WEB_SITE, /readWebSite\(/u);
});

test('the content policy forbids injection and framing, and never allows eval', () => {
  const csp = /const CSP = `([^`]+)`/u.exec(PROTOCOL)?.[1];
  assert.ok(csp, 'the app must define a content policy');
  for (const rule of ["default-src 'self'", "script-src 'self'", "object-src 'none'", "frame-src 'none'",
    "frame-ancestors 'none'", "base-uri 'none'", "form-action 'none'", "worker-src 'self'"]) {
    assert.ok(csp.includes(rule), `CSP is missing ${rule}`);
  }
  assert.doesNotMatch(csp, /unsafe-eval|unsafe-inline'[^;]*script-src|script-src[^;]*unsafe-inline/u,
    'scripts must never be inline or evaluated');
  assert.match(PROTOCOL, /Origin/u, 'the app protocol checks the request origin');
});

test('external links are allowlisted predicates, not free-form URLs', () => {
  // These predicates are the whole allowlist for opening the system browser.
  for (const hostile of ['javascript:alert(1)', 'file:///C:/Windows/System32/calc.exe', 'http://lrc.red/s/abc',
    'https://lrc.red.evil.example/s/abc', 'https://evil.example/s/GBAYE9200070', 'data:text/html,<script>']) {
    assert.equal(isLrcRedPage(hostile), false, `lrc.red must reject ${hostile}`);
    assert.equal(isNeteaseSongPage(hostile), false, `NetEase must reject ${hostile}`);
    assert.equal(isGeniusPage(hostile), false, `Genius must reject ${hostile}`);
    assert.equal(isAppPage(hostile), false, `the app page guard must reject ${hostile}`);
  }
  assert.equal(isLrcRedPage('https://lrc.red/s/GBAYE9200070'), true);
  assert.equal(isNeteaseSongPage('https://music.163.com/song?id=1901371647'), true);
  assert.equal(isAppPage('luma://app/index.html'), true);
  assert.equal(isAppPage('luma://app/'), true);
  // A page with the right scheme but a different host, port or credentials is not Luma.
  for (const impostor of ['luma://app.something/', 'luma://app:8080/', 'luma://user:pass@app/', 'luma://app/../evil',
    'luma://app/settings', 'file:///C:/app/index.html', 'https://app/index.html']) {
    assert.equal(isAppPage(impostor), false, `the app page guard must reject ${impostor}`);
  }
  // In development only the exact loopback origin counts.
  assert.equal(isAppPage('http://127.0.0.1:5173/', 'http://127.0.0.1:5173'), true);
  assert.equal(isAppPage('http://127.0.0.1:5173/settings', 'http://127.0.0.1:5173'), false);
  assert.equal(isAppPage('http://127.0.0.1:5174/', 'http://127.0.0.1:5173'), false);
  assert.equal(isAppPage('http://localhost:5173/', 'http://127.0.0.1:5173'), false);

  // Every place that opens the browser must sit behind a guard in the same handler.
  const opens = [...MAIN.matchAll(/shell\.openExternal\(/g)].map((match) => match.index ?? 0);
  assert.ok(opens.length >= 5, 'the audit expects the known call sites');
  for (const index of opens) {
    const handlerStart = Math.max(0, MAIN.lastIndexOf('ipcMain.', index));
    // Include what follows the call: a constant URL such as RELEASES_URL is its own allowlist.
    const region = MAIN.slice(handlerStart, index + 120);
    if (region.startsWith("ipcMain.handle('edge-media:open-spotify',")) {
      assert.match(region, /^ipcMain\.handle\('edge-media:open-spotify', \(event\) => \{\s+appWindow\(event\);\s+return shell\.openExternal\('microsoft-edge:https:\/\/open\.spotify\.com\/'\);\s+\}\);/u);
      continue;
    }
    assert.match(region, /throw new|RELEASES_URL|is[A-Z]|allowed|read[A-Z]\w*\(|lastfm\.begin\(/u,
      `shell.openExternal near offset ${index} has no allowlist in front of it`);
  }
});

test('the update path can never launch an unsigned file', () => {
  const updates = source('electron/windows-update.ts');
  const install = updates.slice(updates.indexOf('async install('), updates.indexOf('stop()'));
  // The order is: find the release, check it, ask the user, verify the running copy,
  // download, verify the downloaded file, and only then launch.
  const order = ['await this.find()', 'await confirm(', 'this.verify(this.currentExe', 'await downloadWindowsAsset',
    'this.verify(path', 'await this.launch(path'];
  let previous = -1;
  for (const step of order) {
    const index = install.indexOf(step);
    assert.ok(index > previous, `install() must run ${step} after the previous check`);
    previous = index;
  }
  assert.match(updates, /redirect:\s*'error'/u, 'asset redirects are refused by default');
  assert.match(updates, /RELEASE_ASSET_ORIGINS/u);
  assert.match(updates, /hash\.digest\('hex'\) !== release\.digest/u);
  assert.match(updates, /bytes !== release\.bytes/u);
  assert.match(updates, /mode !== 'signed' \|\| !this\.signer/u, 'an unsigned build stays in manual mode');
});

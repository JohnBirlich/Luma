import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clearWebSession, WebSessionResetMarkers } from '../electron/web-session.js';
import { webGuestUrl, webPlayerUrl, webSiteUrl } from '../src/shared/web-site.js';

test('navigation and player scopes are distinct and only accept the selected service', () => {
  const account = 'https://accounts.spotify.com/login?continue=spotify';
  const player = 'https://open.spotify.com/collection#recent';
  assert.equal(webGuestUrl('spotify', account)?.href, account);
  assert.equal(webPlayerUrl('spotify', account), undefined);
  assert.equal(webPlayerUrl('spotify', player)?.href, player);
  assert.equal(webSiteUrl('spotify', player), undefined);
  assert.equal(webGuestUrl('yandex', account), undefined);
  assert.equal(webGuestUrl('spotify', 'https://example.test/'), undefined);
  assert.equal(webGuestUrl('spotify', 'http://open.spotify.com/'), undefined);
  assert.equal(webGuestUrl('spotify', 'https://open.spotify.com:8080/'), undefined);
  assert.equal(webPlayerUrl('yandex', 'https://passport.yandex.ru/'), undefined);
  assert.equal(webPlayerUrl('yandex', 'https://yandex.ru/'), undefined);
  assert.equal(webPlayerUrl('yandex', 'https://music.yandex.com/album/1')?.hostname, 'music.yandex.com');
});

test('each guest guards initial loads, popup routes, navigations and redirects', () => {
  const source = readFileSync(new URL('../electron/web-site.ts', import.meta.url), 'utf8');
  assert.match(source, /const safe = webGuestUrl\(site, url/);
  assert.match(source, /setWindowOpenHandler\(\(\{ url, postBody \}\) => \{\s*if \(!postBody && webGuestUrl\(site, url\)\)/);
  assert.match(source, /contents\.on\('will-redirect', guard\)/);
  assert.match(source, /event\.isMainFrame && !webGuestUrl\(site, event\.url\)\) event\.preventDefault/);
  assert.match(source, /guest\.loaded === contents\.getURL\(\) && !!webPlayerUrl/);
  assert.match(source, /!player\) \{\s*guest\.controls = undefined;\s*this\.publish\(guest, \{ track: undefined/);
});

function session(log: string[], fail?: 'cache' | 'cookies') {
  return {
    closeAllConnections: async () => { log.push('connections'); },
    clearStorageData: async () => { log.push('storage'); },
    clearAuthCache: async () => { log.push('auth'); },
    clearCache: async () => { log.push('cache'); if (fail === 'cache') throw new Error('test failure'); },
    flushStorageData: () => { log.push('flush storage'); },
    cookies: {
      flushStore: async () => { log.push('flush cookies'); },
      get: async () => { log.push('verify'); return fail === 'cookies' ? [{ name: 'still present' }] : []; },
    } as unknown as Electron.Cookies,
  };
}

test('session reset completes only after clearing and verifying the isolated store', async () => {
  const log: string[] = [];
  await clearWebSession(session(log));
  assert.deepEqual(log, ['connections', 'storage', 'auth', 'cache', 'flush storage', 'flush cookies', 'verify']);
  await assert.rejects(clearWebSession(session([], 'cache')));
  await assert.rejects(clearWebSession(session([], 'cookies')), /cookie data remains/);
});

test('an unfinished reset remains blocked after restarting, independently per provider', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'luma-session-reset-'));
  try {
    const first = new WebSessionResetMarkers(() => temp);
    assert.equal(first.pending('spotify'), false);
    await first.begin('spotify');
    await first.begin('spotify');
    const restarted = new WebSessionResetMarkers(() => temp);
    assert.equal(restarted.pending('spotify'), true);
    assert.equal(restarted.pending('yandex'), false);
    await restarted.finish('spotify');
    assert.equal(new WebSessionResetMarkers(() => temp).pending('spotify'), false);
  } finally { await rm(temp, { force: true, recursive: true }); }
});


test('same-host sign-in and authentication callback routes are not player documents', () => {
  assert.ok(webPlayerUrl('spotify', 'https://open.spotify.com/intl-en/collection/tracks'));
  assert.ok(webPlayerUrl('yandex', 'https://music.yandex.ru/'));
  assert.equal(webPlayerUrl('spotify', 'https://open.spotify.com/intl-en/login'), undefined);
  assert.equal(webPlayerUrl('yandex', 'https://music.yandex.ru/oauth/callback'), undefined);
});

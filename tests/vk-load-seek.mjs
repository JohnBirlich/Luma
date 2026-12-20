// Narrow Windows regression; the official VK hosts resolve only to local fixture responses here.
import assert from 'node:assert/strict';
import { app, BrowserWindow, session } from 'electron';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { VkSite } from '../dist-electron/electron/vk-site.js';
import { parseByteRange } from '../dist-electron/electron/protocol.js';
import { VK_SITE_PARTITION } from '../dist-electron/src/shared/vk-site.js';
import { vkPlayerPage, vkPublicPage, vkQrPage } from './fixtures/vk-site.mjs';

const parent = await realpath(tmpdir());
const folder = await mkdtemp(join(parent, 'luma-vk-load-seek-'));
app.setPath('appData', folder);
app.setPath('userData', folder);
app.commandLine.appendSwitch('mute-audio');
const wait = async (label, check, ms = 10000) => {
  const end = Date.now() + ms;
  do { const value = await check(); if (value) return value; await delay(100); } while (Date.now() < end);
  throw new Error('Timed out: ' + label);
};
void app.whenReady().then(async () => {
  const browser = new BrowserWindow({ width: 900, height: 660, show: true, title: 'Luma isolated VK regression' });
  await browser.loadURL('data:text/html,<title>Luma isolated VK regression</title>');
  const vk = new VkSite();
  const partition = session.fromPartition(VK_SITE_PARTITION);
  const sample = await readFile(new URL('../public/demo/afterimage.mp3', import.meta.url));
  let audioPage = false, svgReady;
  const html = body => new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  partition.protocol.handle('https', request => {
    const url = new URL(request.url);
    if (url.origin !== 'https://vk.ru') return new Response(null, { status: 404 });
    if (url.pathname === '/login') return Response.redirect(url.origin + '/' + url.search);
    if (url.pathname === '/qr-fixture.svg') return new Promise(resolve => {
      svgReady = () => resolve(new Response('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>', { headers: { 'Content-Type': 'image/svg+xml' } }));
    });
    if (url.pathname === '/') return html(vkQrPage + '<img alt="" src="/qr-fixture.svg">');
    if (url.pathname === '/fixture.mp3') {
      const header = request.headers.get('Range');
      const range = header && parseByteRange(header, sample.length);
      const body = range ? sample.subarray(range.start, range.end + 1) : sample;
      return new Response(body, { status: range ? 206 : 200, headers: {
        'Content-Type': 'audio/mpeg', 'Content-Length': String(body.length), 'Accept-Ranges': 'bytes',
        ...(range && { 'Content-Range': 'bytes ' + range.start + '-' + range.end + '/' + sample.length }),
      } });
    }
    return html(audioPage ? vkPlayerPage('/fixture.mp3') : vkPublicPage);
  });
  const bounds = { x: 10, y: 10, width: 850, height: 575 };
  try {
    vk.open(browser, 1, 'https://vk.ru/audio', bounds);
    await wait('the QR page is ready and visible without its secondary asset', () => svgReady && vk.active?.state.phase === 'ready'
      && vk.active.state.signIn && vk.active.view.getVisible() && vk.active.view.webContents.isLoading());
    const qr = vk.active.view.webContents;
    await delay(18500);
    assert.ok(qr.isLoading() && vk.active.state.phase === 'ready' && vk.active.view.getVisible(), 'QR remains visible beyond the old timeout');
    svgReady();
    console.log('VK QR: ready and visible with a resource held past the old 18-second deadline.');
    vk.close(browser,1);
    audioPage = true;
    vk.open(browser,2,'https://vk.ru/audio',bounds);
    const page = await wait('VK track fixture is loaded', () => vk.active?.state.phase === 'ready' &&
      vk.active.state.track?.title && vk.active.view.webContents);
    await page.executeJavaScript("document.querySelector('#fixture-toggle').click()", true);
    await wait('MP3 is decoding', () => page.executeJavaScript("document.querySelector('audio').currentTime > .25"));
    await page.executeJavaScript("document.querySelector('audio').pause(); navigator.mediaSession.setActionHandler('seekto', () => {});");
    await wait('seek range appears', () => vk.active?.state.track?.timeline?.seek);
    assert.equal(await vk.command(browser,2,'seek',.5), true);
    assert.equal(await page.executeJavaScript("(() => {const a=document.querySelector('audio'); return !a.seeking && Math.abs(a.currentTime-a.duration/2)<.3;})()"), true);
    assert.equal(await vk.command(browser,2,'seek',1.2), false);
    console.log('VK seek: real paused MP3 moved to half duration despite an inert Media Session handler; out-of-range target rejected.');
  } finally {
    svgReady?.();
    vk.close();
    if (!browser.isDestroyed()) browser.destroy();
    const rel = relative(parent, await realpath(folder));
    if (rel.startsWith('luma-vk-load-seek-') && !rel.includes(sep)) {
      await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
    }
  }
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });

// Run after the production build: electron tests/desktop-local-failure-smoke.mjs
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { rmSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow } from 'electron';
import { DesktopLibrary } from '../dist-electron/electron/library.js';
import { APP_PROFILE_DIR } from '../dist-electron/src/shared/app-info.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const temp = resolve(tmpdir());
const profile = await mkdtemp(join(temp, 'luma-corrupt-wav-smoke-'));
const devProfile = join(profile, APP_PROFILE_DIR + ' Dev');
app.setAppPath(root);
app.setPath('appData', profile);
app.disableHardwareAcceleration();
delete process.env.LUMA_DEV_SERVER_URL;
process.on('exit', () => {
  if (dirname(profile) !== temp) return;
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* Chromium may still hold its temp cache on Windows. */ }
});

function wav(seconds) {
  const hz = 8000, length = hz * 2 * seconds;
  const bytes = Buffer.alloc(44 + length);
  bytes.write('RIFF', 0); bytes.writeUInt32LE(36 + length, 4); bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(hz, 24); bytes.writeUInt32LE(hz * 2, 28);
  bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34); bytes.write('data', 36); bytes.writeUInt32LE(length, 40);
  return bytes;
}
async function wait(label, check) {
  const end = Date.now() + 15000;
  while (Date.now() < end) { const result = await check(); if (result) return result; await delay(50); }
  throw Error('Timed out: ' + label);
}
async function prepare() {
  const tracks = [['First.wav', wav(2)], ['BrokenA.wav', 'not audio A'], ['BrokenB.wav', 'not audio B'], ['Next.wav', wav(12)]];
  const paths = tracks.map(([name]) => join(profile, name));
  await Promise.all(tracks.map(([, data], index) => writeFile(paths[index], data)));
  const library = await DesktopLibrary.open(devProfile);
  const added = await library.importPaths(paths);
  assert.equal(added.failures.length, 0); assert.equal(added.added.length, 4);
  const [first, badA, badB, next] = added.added;
  const names = new Map(added.tracks.map(track => [track.id, track.title]));
  await import('../dist-electron/electron/main.js');
  return {first,badA,badB,next,names};
}
async function checkPlayback({first,badA,badB,next,names}) {
  await app.whenReady();
  assert.equal(app.getPath('userData'), devProfile);
  const win = await wait('main window', () => BrowserWindow.getAllWindows()[0]);
  const wc = win.webContents;
  wc.setAudioMuted(true);
  const run = script => wc.executeJavaScript(script, true);
  await wait('initial load', () => run("!!document.querySelector('.hero-action') && !!localStorage.getItem('luma-player:v1')"));
  const state = () => run(`(() => {
    const queue = JSON.parse(localStorage.getItem('luma-player:v1')).queue;
    const decks = [...document.querySelectorAll('audio')].map(a => ({src:a.currentSrc || a.src, playing:!a.paused && !a.ended, time:a.currentTime}));
    return {id:queue.currentId, order:queue.order, decks, error:!!document.querySelector('.toast-error'), attempts:window.__localPlayAttempts};
  })()`);
  const seed = async (order, repeat='off', autoNext=true) => {
    await run(`window.addEventListener('pagehide', () => {
      const key='luma-player:v1', p=JSON.parse(localStorage.getItem(key));
      p.showDemos=false; p.nativeFloat=false; p.resumeRepeat=${JSON.stringify(repeat)}; p.resumeShuffle=false;
      p.playback={...p.playback,autoNext:${autoNext},autoPlay:false,rememberQueue:true,rememberRepeat:true,crossfade:0,startPage:'player'};
      p.queue={order:${JSON.stringify(order)},currentId:${JSON.stringify(order[0])},repeat:p.resumeRepeat,beforeShuffle:null};
      localStorage.setItem(key,JSON.stringify(p));
    },{once:true})`);
    const loaded=once(wc,'did-finish-load'); wc.reload(); await loaded;
    await wait('queue restored before playing', () => run(`document.querySelector('.home-now .hero-track h2')?.title === ${JSON.stringify(names.get(order[0]))} && document.querySelector('.hero-action')?.disabled === false`));
    await run(`(() => {
      window.__localPlayAttempts=0; const play=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(...args){window.__localPlayAttempts++; return play.apply(this,args)};
    })()`);
  };
  const play = () => run("document.querySelector('.hero-action').click()");
  const playing = async (id, minimum) => {
    const s = await state();
    return s.id === id && s.decks.some(d => d.src.endsWith('/'+id) && d.playing && d.time > minimum);
  };
  await seed([first, badA, next]);
  await play(); await wait('first WAV is advancing', () => playing(first, 0.1));
  await wait('third WAV actually advances past broken second file', () => playing(next, 0.25));
  assert.deepEqual((await state()).order, [first,badA,next]);
  console.log('PASS valid WAV -> invalid WAV -> advancing valid WAV; queue order retained');

  const stopped = async id => { const s=await state(); return s.id===id && s.error && s.attempts>0 && s.decks.every(d=>!d.playing); };
  for (const [label, order, repeat, autoNext, terminal] of [
    ['all-broken repeat-all stops', [badA,badB], 'all', true, badB],
    ['repeat-one does not skip', [badA,next], 'one', true, badA],
    ['auto-next off does not skip', [badA,next], 'off', false, badA],
  ]) {
    await seed(order,repeat,autoNext);
    await play(); await wait(label, () => stopped(terminal));
    const attempts=(await state()).attempts;
    await delay(1150);
    assert.ok(await stopped(terminal), label); assert.equal((await state()).attempts, attempts, label + ': loop');
    if (repeat==='all') {
      await play();
      await wait('manual retry starts a new bounded chain', () => stopped(badA));
    }
    console.log('PASS ' + label);
  }
}
try { const fixture = await prepare(); void checkPlayback(fixture).then(() => app.exit(0), error => { console.error(error); app.exit(1); }); }
catch (error) { console.error(error); app.exit(1); }

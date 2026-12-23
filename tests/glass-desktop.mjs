// Run with the repository's Electron after npm run build. This test never uses the installed profile.
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow } from 'electron';

const root = fileURLToPath(new URL('../', import.meta.url));
const profile = await mkdtemp(join(tmpdir(), 'luma-glass-desktop-'));
app.setAppPath(process.env.LUMA_PERF_BASELINE === "1" ? join(root, "perf-before") : process.env.LUMA_PERF_LEAN === "1" ? join(root, "perf-lean") : root);
app.setPath('appData', profile);
delete process.env.PORTABLE_EXECUTABLE_FILE;
delete process.env.LUMA_DEV_SERVER_URL;
await import('../dist-electron/electron/main.js');
const waitFor = async (label, check) => {
  for (let attempt = 0; attempt < 160; attempt++) {
    if (await check()) return;
    await delay(50);
  }
  throw Error('Timed out: ' + label);
};
async function smoke() {
try {
  await app.whenReady();
  let win;
  await waitFor('source window', () => (win = BrowserWindow.getAllWindows()[0]));
  assert.ok(app.getPath('userData').startsWith(profile));
  win.webContents.setAudioMuted(true);
  const run = (fn, ...args) =>
    win.webContents.executeJavaScript('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')', true);
  const assertLensOnly = async selector => {
    const layers = await run(selector => {
      const button = document.querySelector(selector);
      return [button, button.querySelector('.nav-glyph')].filter(Boolean).map(node => {
        const style = getComputedStyle(node);
        return [style.backgroundColor, style.backgroundImage, style.boxShadow];
      });
    }, selector);
    for (const layer of layers) assert.deepEqual(layer, ['rgba(0, 0, 0, 0)', 'none', 'none'], selector);
  };
  const has = (selector) => run(selector => !!document.querySelector(selector), selector);
  const click = async (selector) => {
    await waitFor(selector, () => has(selector));
    await run(selector => document.querySelector(selector).click(), selector);
  };
  win.webContents.setBackgroundThrottling(false);
  const nav = (n) => click('.nav-group .nav-item:nth-child(' + n + ')');
  const material = () => run(() => {
    const shell = document.querySelector('.app-shell');
    const main = document.querySelector('.main-pane');
    const player = document.querySelector('.player-bar');
    const nav = document.querySelector('.sidebar');
    const short = innerWidth <= 700 && innerHeight <= 650;
    const minButton = short ? 34 : 44;
    const box = player.getBoundingClientRect();
    const frame = shell.getBoundingClientRect();
    const navBox = nav.getBoundingClientRect();
    const flow = main.getBoundingClientRect();
    const control = [...player.querySelectorAll('.transport-controls button')];
    const labels = [...player.querySelectorAll('.playing-mini strong, .playing-mini small')];
    return {
      width: innerWidth,
      height: innerHeight,
      leftGap: box.left - frame.left,
      rightGap: frame.right - box.right,
      navLeftGap: navBox.left - frame.left,
      navRightGap: frame.right - navBox.right,
      compactInset: parseFloat(getComputedStyle(player).marginLeft),
      rounded: parseFloat(getComputedStyle(player).borderTopLeftRadius) >= (short ? 40 : 70),
      filter: getComputedStyle(player).backdropFilter,
      navFilter: getComputedStyle(nav).backdropFilter,
      under: flow.bottom - box.top,
      glass: shell.hasAttribute('data-liquid-glass'),
      reserve: parseFloat(getComputedStyle(main).scrollPaddingBottom),
      flatLabels: labels.every(label => getComputedStyle(label).backgroundImage === 'none'
        && getComputedStyle(label).backgroundColor === 'rgba(0, 0, 0, 0)'),
      buttons: control.map(button => { const r = button.getBoundingClientRect(); const s = getComputedStyle(button); return [r.width, r.height, s.backgroundColor, s.backgroundImage, s.boxShadow]; }),
      buttonsFit: control.length === 5 && control.every(button => {
        const rect = button.getBoundingClientRect();
        const style = getComputedStyle(button);
        return style.backgroundImage === 'none' && style.boxShadow === 'none' && style.backgroundColor === 'rgba(0, 0, 0, 0)'
          && rect.x >= box.x && rect.right <= box.right && rect.y >= box.y && rect.bottom <= box.bottom
          && (innerWidth > 700 || (rect.width >= minButton && rect.height >= minButton));
      }),
    };
  });
  await click('.title-settings');
  await click('.settings-page [aria-label="Внешний вид"]');
  await click('[data-theme-choice="macos"]');
  await waitFor('macOS theme', () => has('.app-shell[data-theme="macos"][data-liquid-glass]'));
  if (!await run(() => matchMedia('(prefers-reduced-transparency: no-preference) and (forced-colors: none)').matches
      && CSS.supports('backdrop-filter', 'blur(1px)'))) throw Error('Glass compositor unavailable in this test session');
  if (await has('#play-queue')) await click('#play-queue .queue-close');
  if (process.env.LUMA_BENCHMARK === '1') {
    const wc = win.webContents;
    wc.setBackgroundThrottling(false);
    const evaluate = run;
    await click('.nav-group .nav-item:nth-child(1)');
    await waitFor('home page', () => has('.home-now'));
    console.log('Glass and Home ready');
  const session = wc.debugger;
  session.attach('1.3');
  await session.sendCommand('Performance.enable');
  const metrics = async () => Object.fromEntries((await session.sendCommand('Performance.getMetrics')).metrics.map(({name,value}) => [name, value]));
  await delay(600);
  async function measure(kind, i) {
    await delay(320);
    const before = await metrics();
    const timing = await evaluate((kind) => new Promise(resolve => {
      const rail = document.querySelector('.nav-group');
      const tabs = Array.from(rail.querySelectorAll('.nav-item'));
      const pane = document.querySelector('.main-pane');
      const clock = document.querySelector('.player-bar .timeline .range');
      const positionBefore = Number(clock?.value);
      const frames = [];
      const start = performance.now();
      let priorFrame = start, count = 0, lastTab = -1;
      const timer = kind === 'navigation' ? setInterval(() => {
        const tab = Math.floor((performance.now() - start) / 500) % tabs.length;
        tabs[tab].dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }));
        if (tab !== lastTab) { count++; lastTab = tab; }
      }, 8) : kind === 'scroll' ? setInterval(() => {
        pane.scrollTop = Math.abs(Math.sin((performance.now() - start) / 650)) * Math.min(650, pane.scrollHeight - pane.clientHeight);
      }, 16) : 0;
      const tick = (now) => {
        frames.push(now - priorFrame);
        priorFrame = now;
        if (now - start < 3600) return requestAnimationFrame(tick);
        clearInterval(timer);
        const intervals = frames.slice(1).sort((a,b) => a-b);
        resolve({ frames: intervals.length, p95: +intervals[Math.floor(intervals.length * .95)].toFixed(2), over25: intervals.filter(v => v > 25).length, targets: count, seconds: +(Number(clock?.value) - positionBefore).toFixed(2) });
      };
      requestAnimationFrame(tick);
    }), kind);
    const after = await metrics();
    const keys = ['TaskDuration','ScriptDuration','RecalcStyleDuration','LayoutDuration','LayoutCount','RecalcStyleCount'];
    const delta = Object.fromEntries(keys.map(k => [k, +((after[k]-before[k])*(k.endsWith('Duration')?1000:1)).toFixed(2)]));
    console.log(JSON.stringify({ kind, run: i, ...timing, ...delta }));
    if (kind === 'playing') assert.ok(timing.seconds > 2.8 && timing.seconds < 4.5, 'the player clock must advance at real speed');
  }
  for(let i=0;i<3;i++) {
    await measure('navigation',i);
    await measure('scroll',i);
  }
  const queueOn = await evaluate(() => document.querySelector('.queue-toggle').getAttribute('aria-pressed') === 'true');
  if (!queueOn) await click('.queue-toggle');
  await click('.player-bar .play-button');
  await waitFor('benchmark playback', () => evaluate(() => Number(document.querySelector('.player-bar .timeline .range')?.value) > 0.3));
  for(let i=0;i<3;i++) await measure('playing',i);
  await click('.player-bar .play-button');
  await delay(350);
  const before = await evaluate(() => document.querySelector('.player-bar .timeline .range').value);
  await delay(440);
  assert.equal(await evaluate(() => document.querySelector('.player-bar .timeline .range').value), before);
  session.detach();
    app.exit(0);
    return;
  }
  const point = selector => run(selector => {
    const node = document.querySelector(selector);
    clearInterval(window.qaPointerMotion);
    const move = () => node.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }));
    move();
    window.qaPointerMotion = setInterval(move, 64);
  }, selector);
  const stopPointer = () => run(() => clearInterval(window.qaPointerMotion));
  const lensState = (selector, pseudo) => run((selector, pseudo) => {
    const node = document.querySelector(selector);
    const style = getComputedStyle(node, pseudo);
    const rect = node.getBoundingClientRect();
    const matrix = new DOMMatrix(style.transform === 'none' ? undefined : style.transform);
    return { x: pseudo ? matrix.m41 : rect.x + rect.width / 2, y: pseudo ? matrix.m42 : rect.y,
      opacity: Number(style.opacity), passive: style.pointerEvents === 'none',
      filter: style.backdropFilter, radius: style.borderTopLeftRadius };
  }, selector, pseudo);
  const waitOnTab = (label, selector, target, pseudo) => waitFor(label, async () => {
    const expected = await run((selector, target, pseudo) => {
      const item = document.querySelector(target);
      if (!item) return null;
      const bounds = item.getBoundingClientRect();
      if (pseudo) return { x: item.offsetLeft, y: item.offsetTop };
      if (selector === '.sidebar-glass-lens') return { y: bounds.top };
      return { x: bounds.left + bounds.width / 2 };
    }, selector, target, pseudo);
    const lens = await lensState(selector, pseudo);
    return expected && lens.opacity > .9 &&
      Object.entries(expected).every(([axis, value]) => Math.abs(lens[axis] - value) < 3);
  });
  const checkLens = async label => {
    const selector = '.glass-nav-lens';
    const home = '.nav-group .nav-item:nth-child(1)';
    const target = '.nav-group .nav-item:nth-child(2)';
    await nav(1);
    await waitOnTab(label + ' idle bottom', selector, home);
    await assertLensOnly(home);
    await point(home);
    await waitFor(label + ' pointer activates bottom lens', async () => (await lensState(selector)).opacity > .8);
    const from = await lensState(selector);
    const end = await run(selector => { const r = document.querySelector(selector).getBoundingClientRect(); return r.x + r.width / 2; }, target);
    await point(target);
    await waitFor(label + ' bottom lens follows search', async () => {
      const m = await lensState(selector);
      return m.opacity > .25 && m.x > from.x + 1 && Math.abs(m.x - end) < 3;
    });
    const ink = await lensState(selector);
    assert.ok(ink.passive && ink.filter.includes('luma-nav-refraction') && ink.radius === '999px');
    assert.ok(await has(home + '[aria-current="page"]'), 'mouse movement never switches tabs');
    await stopPointer();
    await waitOnTab(label + ' idle after pointer travel', selector, home);
    await point(target);
    await stopPointer();
    await run(() => document.querySelector('.main-pane').dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' })));
    await waitOnTab(label + ' leaving nav returns to Home', selector, home);
    await nav(2);
    await waitFor(label + ' click still navigates', () => has(target + '[aria-current="page"]'));
    await waitOnTab(label + ' click alone anchors lens', selector, target);
  };
  win.setSize(620, 520);
  await waitFor('compact macOS lens', async () => (await material()).width === 620);
  await nav(4);
  await waitFor('macOS Menu selection', () => has('.nav-group .nav-item:nth-child(4)[aria-current="page"]'));
  await run(() => document.querySelector('.nav-group').setAttribute('data-nav-pointer', ''));
  await waitFor('compact lens settled for pixel sampling', () => run(() => {
    const lens = document.querySelector('.glass-nav-lens');
    const active = document.querySelector('.nav-group .nav-item[aria-current="page"]');
    const a = lens.getBoundingClientRect(), b = active.getBoundingClientRect();
    return Math.abs(a.x + a.width / 2 - b.x - b.width / 2) < 1 && getComputedStyle(lens).opacity === '1';
  }));
  // Pixel-level proof that the production Electron compositor moves the scene
  // under the rim, not merely that the CSS filter string was accepted.
  // Allow the compositor to finish the resize and the navigation transition.
  await delay(450);
  const opticalSample = await run(() => {
    const lens = document.querySelector('.glass-nav-lens');
    const box = lens.getBoundingClientRect();
    const stripes = document.createElement('span');
    stripes.id = 'qa-optics-pattern';
    stripes.style.cssText = 'position:absolute;inset:-10px 0;z-index:0;pointer-events:none;background:repeating-linear-gradient(45deg,#000 0 3px,#fff 3px 6px)';
    lens.before(stripes);
    lens.style.backdropFilter = 'url(#luma-nav-refraction)';
    lens.style.background = 'none';
    lens.style.boxShadow = 'none';
    return { x: Math.round(box.x + 2), y: Math.round(box.y + 2), width: Math.floor(box.width - 4), height: Math.floor(box.height - 4) };
  });
  let displaced = 0;
  try {
    for (let attempt = 0; attempt < 3 && displaced <= 85; attempt++) {
      await run(() => { document.querySelector('.glass-nav-lens').style.backdropFilter = 'url(#luma-nav-refraction)'; });
      await delay(140);
      const bent = (await win.webContents.capturePage(opticalSample)).toBitmap();
      await run(() => { document.querySelector('.glass-nav-lens').style.backdropFilter = 'none'; });
      await delay(140);
      const flat = (await win.webContents.capturePage(opticalSample)).toBitmap();
      assert.ok(bent.length > 0 && bent.length === flat.length);
      displaced = bent.filter((channel, i) => i % 4 !== 3 && Math.abs(channel - flat[i]) > 45).length;
    }
  } finally {
    await run(() => {
      document.querySelector('#qa-optics-pattern').remove();
      document.querySelector('.nav-group').removeAttribute('data-nav-pointer');
      const lens = document.querySelector('.glass-nav-lens');
      for (const property of ['backdrop-filter', 'background', 'box-shadow']) lens.style.removeProperty(property);
    });
  }
  assert.ok(displaced > 85, 'real backdrop pixels displaced at the curved rim: ' + displaced);
  console.log('Refracted backdrop sample: ' + displaced + ' RGB channels changed by more than 45/255.');
  await checkLens('macOS');
  const checkWideLens = async label => {
    win.setSize(1200, 700);
    await waitFor(label + ' wide sidebar', async () => (await material()).width === 1200);
    const selector = '.sidebar-glass-lens';
    const home = '.navigation .nav-item:nth-child(1)';
    const target = '.sidebar-shortcuts .radio-shortcut';
    await nav(1);
    await waitOnTab(label + ' idle sidebar', selector, home);
    await assertLensOnly(home);
    await point(home);
    await waitFor(label + ' pointer lights sidebar', async () => (await lensState(selector)).opacity > .8);
    const first = await lensState(selector);
    await point(target);
    await waitFor(label + ' sidebar lens follows pointer down', async () => {
      const m = await lensState(selector);
      const y = await run(target => document.querySelector(target).getBoundingClientRect().y, target);
      return m.opacity > .25 && m.y > first.y + 2 && Math.abs(m.y - y) < 3;
    });
    assert.ok(await has(home + '[aria-current="page"]'));
    assert.ok(await run(() => {
      const lens = document.querySelector('.sidebar-glass-lens').getBoundingClientRect();
      const rail = document.querySelector('.sidebar').getBoundingClientRect();
      return lens.left >= rail.left && lens.right <= rail.right + 1 && lens.top >= rail.top && lens.bottom <= rail.bottom + 1;
    }), label + ' no sidebar clipping');
    await point('.sidebar-footer .add-button');
    await waitOnTab(label + ' import never triggers lens', selector, home);
    await point('.sidebar-footer .sidebar-diagnostic');
    assert.equal(await has('[data-nav-pointer]'), false);
    await stopPointer();
    await click('.sidebar-footer .sidebar-diagnostic');
    await waitFor(label + ' diagnostics still opens', () => has('.sidebar-diagnostic[aria-current="page"]'));
    await waitOnTab(label + ' diagnostics anchors lens', selector, '.nav-group .nav-item:nth-child(4)');
    win.setSize(620, 520);
    await waitFor(label + ' compact layout again', async () => (await material()).width === 620);
  };
  await checkWideLens('macOS');
  const checkHub = async label => {
    await nav(1);
    const selector = '.hub-tabs';
    const home = '.hub-tabs [data-home-tab="home"]';
    const target = '.hub-tabs [data-home-tab="mine"]';
    await click(home);
    await waitFor(label + ' Home tab', () => has(home + '[aria-current="page"]'));
    await waitOnTab(label + ' idle Home tabs', selector, home, '::before');
    await assertLensOnly(home);
    await point(home);
    await waitFor(label + ' pointer lights Home tabs', async () => (await lensState(selector, '::before')).opacity > .8);
    const first = await lensState(selector, '::before');
    const end = await run(selector => {
      const tab = document.querySelector(selector);
      return { x: tab.offsetLeft, y: tab.offsetTop };
    }, target);
    await point(target);
    let sample;
    try {
      await waitFor(label + ' Home lens follows pointer', async () => {
        sample = await lensState(selector, '::before');
        return sample.opacity > .25 && Math.hypot(sample.x - first.x, sample.y - first.y) > 1
          && Math.abs(sample.x - end.x) < 3 && Math.abs(sample.y - end.y) < 3;
      });
    } catch (error) {
      console.error(label, { first, end, sample });
      throw error;
    }
    assert.ok(await has(home + '[aria-current="page"]'));
    await stopPointer();
    await waitOnTab(label + ' Home lens returns after motion', selector, home, '::before');
    await click(target);
    await waitFor(label + ' Mine still opens', () => has(target + '[aria-current="page"]'));
    await waitOnTab(label + ' clicking Mine anchors lens', selector, target, '::before');
    for (const width of [701, 900, 1200]) {
      win.setSize(width, 700);
      await waitFor(label + ' import button width ' + width, async () => (await material()).width === width);
      const labelFits = await run(() => {
        const button = document.querySelector('.sidebar-footer .add-button');
        const label = button.querySelector('span');
        if (button.getClientRects().length === 0 || getComputedStyle(label).display === 'none') return true;
        const icon = button.querySelector('svg').getBoundingClientRect();
        const rect = button.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(label);
        return icon.width >= 17 && [...range.getClientRects()].every(r => r.left >= icon.right + 4 &&
          r.right <= rect.right - 4 && r.top >= rect.top + 2 && r.bottom <= rect.bottom - 2);
      });
      assert.ok(labelFits, label + ' import label at ' + width);
    }
    assert.ok(await run(() => [...document.querySelectorAll('.sidebar-footer :is(.add-button, .sidebar-diagnostic)')].every(button =>
      getComputedStyle(button, '::before').content === 'none' && getComputedStyle(button).backdropFilter === 'none')),
    label + ' footer actions have no glass or glare');
    win.setSize(620, 520);
    await waitFor(label + ' return to compact', async () => (await material()).width === 620);
  };
  await checkHub('macOS');
  const debuggerSession = win.webContents.debugger;
  debuggerSession.attach('1.3');
  try {
    await debuggerSession.sendCommand('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
    await waitFor('reduced motion preference', () => run(() => matchMedia('(prefers-reduced-motion: reduce)').matches));
    await nav(1);
    await point('.nav-group .nav-item:nth-child(2)');
    assert.equal(await has('[data-nav-pointer]'), false);
    await stopPointer();
    await waitFor('static lens with reduced motion', () => run(() => {
      const lens = document.querySelector('.glass-nav-lens');
      return getComputedStyle(lens).transitionDuration === '0s' && Number(getComputedStyle(lens).opacity) === 1;
    }));
    await debuggerSession.sendCommand('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
    });
    await waitFor('reduced transparency removes lens', () => run(() => matchMedia('(prefers-reduced-transparency: reduce)').matches &&
      getComputedStyle(document.querySelector('.glass-nav-lens')).display === 'none'));
  } finally {
    await debuggerSession.sendCommand('Emulation.setEmulatedMedia', { features: [] });
    debuggerSession.detach();
  }
  await nav(1);
  await click('.home-now .favorite-toggle');
  await click('.sidebar-shortcuts .nav-item:first-of-type');
  await click('.layout-toggle button:nth-child(2)');
  await waitFor('one favorite tile', () => has('.library-grid .track-card'));
  // The short two-row transport and the taller layout have separate size budgets.
  const checkUnderlay = m => {
    const min = m.width > 700 ? 64 : m.height <= 650 ? 148 : 195;
    assert.ok(m.under >= min && m.reserve >= m.under, JSON.stringify(m));
  };
  const checkOptics = m => {
    const lens = m.width <= 900 ? 'luma-transport-compact' : 'luma-transport-wide';
    assert.ok(m.filter.includes(lens) && m.navFilter.includes('blur') && m.navFilter.includes('contrast'), JSON.stringify(m));
  };
  for (const height of [720, 520]) for (const width of [620, 699, 700, 701, 1079, 1080, 1440]) {
    win.setSize(width, height);
    await waitFor('window ' + width, async () => (await material()).width === width && (await material()).height === height);
    const m = await material();
    assert.equal(m.height, height);
    assert.ok(m.rounded && m.flatLabels && m.buttonsFit && m.filter.includes('contrast'), JSON.stringify(m));
    checkUnderlay(m);
    const inset = width <= 700 ? m.compactInset : 10;
    assert.ok(inset >= 10 && Math.abs(m.leftGap - inset) < 1 && Math.abs(m.rightGap - inset) < 1, JSON.stringify(m));
    if (width <= 700) {
      checkOptics(m);
      assert.ok(Math.abs(m.navLeftGap - inset) < 1 && Math.abs(m.navRightGap - inset) < 1, JSON.stringify(m));
    }
  }
  win.setSize(620, 520);
  await waitFor('compact favorites', async () => (await material()).width === 620);
  await run(() => {
    const main = document.querySelector('.main-pane');
    const card = main.querySelector('.card-image');
    const bar = document.querySelector('.player-bar');
    main.scrollTop += Math.max(0, card.getBoundingClientRect().top - bar.getBoundingClientRect().top + 64);
  });
  const overlap = await run(() => {
    const art = document.querySelector('.card-image').getBoundingClientRect();
    const player = document.querySelector('.player-bar').getBoundingClientRect();
    return art.bottom - player.top;
  });
  assert.ok(overlap > 15, 'favorite artwork overlaps the glass from behind: ' + overlap);
  if (process.env.LUMA_GLASS_PREVIEW === '1') {
    await delay(170);
    await writeFile(join(root, 'luma-compact-glass-windows.png'), (await win.webContents.capturePage()).toPNG());
  }
  await nav(3);
  await waitFor('ten demo tiles', () => run(() => document.querySelectorAll('.library-grid .track-card').length === 10));
  const tail = await run(() => {
    const main = document.querySelector('.main-pane');
    const player = document.querySelector('.player-bar');
    const last = [...main.querySelectorAll('.library-grid .track-card')].at(-1);
    main.scrollTop = main.scrollHeight;
    const rect = last.getBoundingClientRect();
    return { gap: player.getBoundingClientRect().top - rect.bottom, fullHeight: rect.height,
      actionsAboveDock: [...last.querySelectorAll('button')].every(button => button.getBoundingClientRect().bottom < player.getBoundingClientRect().top) };
  });
  assert.ok(tail.gap >= 0 && tail.actionsAboveDock, JSON.stringify(tail));
  await nav(2);
  checkUnderlay(await material());
  await nav(4);
  await waitFor('menu present', () => has('.menu-page'));
  checkUnderlay(await material());
  await click('.title-bar .radio-title');
  await waitFor('radio present', () => has('.radio-shelves .station-tile'));
  checkUnderlay(await material());
  await click('.player-bar .play-button');
  await waitFor('demo plays', () => run(() => [...document.querySelectorAll('audio')].some(audio => !audio.paused && audio.currentTime > .1)));
  await click('.player-bar .play-button');
  await waitFor('demo pauses', () => run(() => [...document.querySelectorAll('audio')].every(audio => audio.paused)));
  await click('.player-bar .queue-toggle');
  await waitFor('compact queue opens', () => has('#play-queue[aria-modal=true]'));
  await click('#play-queue .queue-close');
  await waitFor('compact queue closes', async () => !await has('#play-queue'));
  win.setSize(1200, 700);
  await waitFor('wide window', async () => (await material()).width === 1200);
  await click('.title-settings');
  await click('.settings-page [aria-label="Внешний вид"]');
  await click('button[aria-label="Жидкое стекло интерфейса"]');
  await waitFor('glass toggle off', async () => !(await material()).glass);
  assert.equal((await material()).filter, 'none');
  await click('button[aria-label="Жидкое стекло интерфейса"]');
  await waitFor('glass toggle on', async () => (await material()).glass);
  const accents = new Set();
  for (const theme of ['amber', 'ocean', 'violet', 'pine']) {
    await click('[data-theme-choice="' + theme + '"]');
    await waitFor(theme + ' theme', () => has('.app-shell[data-theme="' + theme + '"]'));
    assert.equal((await material()).glass, false, theme + ' starts with glass off');
    await click('button[aria-label="Жидкое стекло интерфейса"]');
    await waitFor(theme + ' glass enabled', async () => (await material()).glass);
    accents.add(await run(() => getComputedStyle(document.querySelector('.app-shell')).getPropertyValue('--accent').trim()));
    await nav(3);
    await waitFor(theme + ' library', () => has('.library-grid .track-card'));
    for (const height of [720, 520]) for (const width of [620, 700, 701, 1080, 1440]) {
      win.setSize(width, height);
      await waitFor(theme + ' window ' + width, async () => (await material()).width === width && (await material()).height === height);
      await waitFor(theme + ' flat controls at ' + width, async () => (await material()).buttonsFit);
      const m = await material();
      const inset = width <= 700 ? m.compactInset : 10;
      assert.ok(m.rounded && m.filter.includes('contrast')
        && m.flatLabels && m.buttonsFit && Math.abs(m.leftGap - inset) < 1 && Math.abs(m.rightGap - inset) < 1, JSON.stringify({ theme, ...m }));
      checkUnderlay(m);
      checkOptics(m);
      if (width <= 700) {
        assert.ok(Math.abs(m.navLeftGap - inset) < 1 && Math.abs(m.navRightGap - inset) < 1, JSON.stringify({ theme, ...m }));
        const scroll = await run(() => {
          const main = document.querySelector('.main-pane');
          const player = document.querySelector('.player-bar').getBoundingClientRect();
          const nav = document.querySelector('.sidebar').getBoundingClientRect();
          const first = main.querySelector('.card-image');
          const cards = main.querySelectorAll('.track-card');
          const last = cards[cards.length - 1];
          const initialScroll = main.scrollTop;
          main.scrollTop = Math.max(0, first.getBoundingClientRect().top + initialScroll - player.top + 34);
          const art = first.getBoundingClientRect();
          const artworkBehind = art.top < player.bottom && art.bottom > player.top;
          const targets = ['.player-bar .play-button', '.sidebar .nav-item'].map(s => document.querySelector(s));
          const controlsClickable = targets.every(target => {
            const rect = target.getBoundingClientRect();
            return target.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
          });
          main.scrollTop = main.scrollHeight;
          const tailClear = last.getBoundingClientRect().bottom <= player.top;
          main.scrollTop = initialScroll;
          return { artworkBehind, controlsClickable, tailClear, navBelow: player.bottom <= nav.top };
        });
        assert.ok(scroll.artworkBehind && scroll.controlsClickable && scroll.tailClear && scroll.navBelow, JSON.stringify({ theme, width, ...scroll }));
        if (width === 620 && process.env.LUMA_GLASS_PREVIEW === '1') {
          await run(() => {
            const main = document.querySelector('.main-pane');
            const art = main.querySelector('.card-image').getBoundingClientRect();
            const top = document.querySelector('.player-bar').getBoundingClientRect().top;
            main.scrollTop += Math.max(0, art.top - top + 44);
          });
          await delay(170);
          await writeFile(join(root, 'luma-glass-' + theme + '.png'), (await win.webContents.capturePage()).toPNG());
        }
      }
    }
    win.setSize(620, 520);
    await waitFor(theme + ' compact navigation', async () => (await material()).width === 620);
    for (const index of [1, 2, 3, 4]) {
      const current = '.nav-group .nav-item:nth-child(' + index + ')[aria-current="page"]';
      await nav(index);
      await waitFor(theme + ' active nav ' + index, () => has(current));
      await waitOnTab(theme + ' idle highlight ' + index, '.glass-nav-lens', current);
      assert.ok(await run(selector => getComputedStyle(document.querySelector(selector + ' .nav-glyph')).backgroundColor === 'rgba(0, 0, 0, 0)', current));
      if (theme === 'ocean' && index === 1 && process.env.LUMA_NAV_PREVIEW === '1') {
        await waitFor('home ready for screenshot', () => has('.home-now'));
        await delay(170);
        await writeFile(join(root, 'luma-ocean-active-home.png'), (await win.webContents.capturePage()).toPNG());
      }
    }
    await checkLens(theme);
    await checkWideLens(theme);
    await checkHub(theme);
    win.setSize(1440, 520);
    await waitFor(theme + ' wide settings', async () => (await material()).width === 1440);
    await click('.title-settings');
    await click('.settings-page [aria-label="Внешний вид"]');
    await click('button[aria-label="Жидкое стекло интерфейса"]');
    await waitFor(theme + ' glass disabled', async () => !(await material()).glass);
    const plain = await material();
    assert.ok(!plain.rounded && plain.filter === 'none' && plain.under <= 1, JSON.stringify({ theme, ...plain }));
  }
  assert.equal(accents.size, 4, 'each tinted theme retains a distinct accent');
  console.log('All four tinted themes: 40 window/theme combinations, scroll underlay, balanced insets, last tile clearance, 34 and 44 px compact controls, color, persistent lens with pointer preview and return in each navigation area, quiet footer buttons, and individual toggles passed.');
  console.log('Windows glass: seven widths; two glass capsules, glass buttons, Favorites and Library scroll, Search, Menu, Radio, local play/pause, queue and glass toggle passed.');
  app.exit(0);
} catch (error) {
  console.error(error);
  app.exit(1);
}

}
void smoke();

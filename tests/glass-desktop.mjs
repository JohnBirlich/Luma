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
app.setAppPath(root);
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
  const has = (selector) => run(selector => !!document.querySelector(selector), selector);
  const click = async (selector) => {
    await waitFor(selector, () => has(selector));
    await run(selector => document.querySelector(selector).click(), selector);
  };
  const nav = (n) => click('.nav-group .nav-item:nth-child(' + n + ')');
  const material = () => run(() => {
    const shell = document.querySelector('.app-shell');
    const main = document.querySelector('.main-pane');
    const player = document.querySelector('.player-bar');
    const nav = document.querySelector('.sidebar');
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
      rounded: parseFloat(getComputedStyle(player).borderTopLeftRadius) >= 70,
      filter: getComputedStyle(player).backdropFilter,
      navFilter: getComputedStyle(nav).backdropFilter,
      under: flow.bottom - box.top,
      glass: shell.hasAttribute('data-liquid-glass'),
      reserve: parseFloat(getComputedStyle(main).scrollPaddingBottom),
      flatLabels: labels.every(label => getComputedStyle(label).backgroundImage === 'none'
        && getComputedStyle(label).backgroundColor === 'rgba(0, 0, 0, 0)'),
      buttonsFit: control.length === 5 && control.every(button => {
        const rect = button.getBoundingClientRect();
        const style = getComputedStyle(button);
        return style.borderTopLeftRadius === '50%' && style.backgroundImage.startsWith('linear-gradient')
          && rect.x >= box.x && rect.right <= box.right && rect.y >= box.y && rect.bottom <= box.bottom
          && (innerWidth > 700 || (rect.width >= 44 && rect.height >= 44));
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
  const checkLens = async (label) => {
    const current = '.nav-group .nav-item[aria-current="page"]';
    const getLens = () => run(selector => {
      const tab = document.querySelector(selector);
      const lens = document.querySelector('.glass-nav-lens');
      const style = getComputedStyle(lens);
      const glyph = getComputedStyle(tab.querySelector('.nav-glyph'));
      const rect = lens.getBoundingClientRect();
      const tabBox = tab.getBoundingClientRect();
      const rail = document.querySelector('.sidebar').getBoundingClientRect();
      const player = document.querySelector('.player-bar').getBoundingClientRect();
      const colors = [style.backgroundImage, style.borderTopColor, style.boxShadow]
        .flatMap(paint => [...paint.matchAll(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/g)]);
      const neutral = colors.length >= 5 && colors.every(([, r, g, b]) => r === g && r === b) &&
        style.backgroundColor === 'rgba(0, 0, 0, 0)';
      return { x: rect.x + rect.width / 2, target: tabBox.x + tabBox.width / 2, opacity: Number(style.opacity), neutral,
        overTop: rail.top - rect.top, overBottom: rect.bottom - rail.bottom,
        gapToPlayer: rect.top - player.bottom, gapToWindow: innerHeight - rect.bottom,
        extraWidth: rect.width - tabBox.width,
        passive: style.pointerEvents === 'none' && lens.getAttribute('aria-hidden') === 'true',
        plainGlyph: glyph.backgroundColor === 'rgba(0, 0, 0, 0)' && glyph.backgroundImage === 'none' && glyph.boxShadow === 'none',
        plainTab: getComputedStyle(tab).backgroundColor === 'rgba(0, 0, 0, 0)' && getComputedStyle(tab).backgroundImage === 'none',
        filter: style.backdropFilter, radius: style.borderTopLeftRadius,
        moving: lens.getAnimations().some(animation => animation.transitionProperty === 'transform' && animation.playState === 'running') };
    }, current);
    await nav(1);
    await waitFor(label + ' lens at Home', async () => { const m = await getLens(); return m.opacity === 1 && Math.abs(m.x - m.target) < 1; });
    const first = await getLens();
    assert.ok(first.passive && first.neutral && first.plainGlyph && first.plainTab && first.filter.includes('luma-nav-refraction') && first.radius === '999px', JSON.stringify(first));
    assert.ok(first.overTop >= 3 && first.overBottom >= 3 && first.gapToPlayer >= 1 && first.gapToWindow >= 0 && first.extraWidth >= 8, JSON.stringify({ label, ...first }));
    const motion = await run(async () => {
      const lens = document.querySelector('.glass-nav-lens');
      const menu = document.querySelector('.nav-group .nav-item:nth-child(4)');
      const center = element => { const r = element.getBoundingClientRect(); return r.x + r.width / 2; };
      const start = center(lens);
      menu.click();
      const end = center(menu);
      for (let frame = 0; frame < 90; frame++) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        const x = center(lens);
        if (x > start + 2 && x < end - 2) return { moved: true, x, start, end };
        if (x >= end - 2) return { moved: false, x, start, end };
      }
      return { moved: false, x: center(lens), start, end,
        duration: getComputedStyle(lens).transitionDuration, selected: menu.getAttribute('aria-current') };
    });
    assert.ok(motion.moved, label + ' lens moving towards Menu: ' + JSON.stringify(motion));
    if (label === 'ocean' && process.env.LUMA_LENS_PREVIEW === '1') {
      await run(() => {
        for (const animation of document.querySelector('.glass-nav-lens').getAnimations()) {
          animation.pause();
          animation.currentTime = 135;
        }
      });
      try {
        await delay(110);
        await writeFile(join(root, 'luma-raised-glass-lens.png'), (await win.webContents.capturePage()).toPNG());
      } finally {
        await run(() => { for (const animation of document.querySelector('.glass-nav-lens').getAnimations()) animation.play(); });
      }
    }
    await waitFor(label + ' lens at Menu', async () => { const m = await getLens(); return m.opacity === 1 && Math.abs(m.x - m.target) < 1; });
    const arrived = await getLens();
    assert.ok(arrived.passive && arrived.plainGlyph && arrived.plainTab, JSON.stringify(arrived));
  };
  win.setSize(620, 520);
  await waitFor('compact macOS lens', async () => (await material()).width === 620);
  await nav(4);
  await waitFor('macOS Menu selection', () => has('.nav-group .nav-item:nth-child(4)[aria-current="page"]'));
  await waitFor('compact lens settled for pixel sampling', () => run(() => {
    const lens = document.querySelector('.glass-nav-lens');
    const active = document.querySelector('.nav-group .nav-item[aria-current="page"]');
    const a = lens.getBoundingClientRect(), b = active.getBoundingClientRect();
    return Math.abs(a.x + a.width / 2 - b.x - b.width / 2) < 1 && getComputedStyle(lens).opacity === '1';
  }));
  // Pixel-level proof that the production Electron compositor moves the scene
  // under the rim, not merely that the CSS filter string was accepted.
  const opticalSample = await run(() => {
    const lens = document.querySelector('.glass-nav-lens');
    const box = lens.getBoundingClientRect();
    const stripes = document.createElement('span');
    stripes.id = 'qa-optics-pattern';
    stripes.style.cssText = 'position:absolute;inset:-10px 0;z-index:1;pointer-events:none;background:repeating-linear-gradient(45deg,#000 0 3px,#fff 3px 6px)';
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
      document.querySelector('.glass-nav-lens').removeAttribute('style');
    });
  }
  assert.ok(displaced > 85, 'real backdrop pixels displaced at the curved rim: ' + displaced);
  console.log('Refracted backdrop sample: ' + displaced + ' RGB channels changed by more than 45/255.');
  await checkLens('macOS');
  const checkWideLens = async (label) => {
    win.setSize(1200, 700);
    await waitFor(label + ' wide sidebar', async () => (await material()).width === 1200);
    const getRailLens = selector => run(selector => {
      const node = document.querySelector(selector);
      const lens = document.querySelector('.sidebar-glass-lens');
      const rail = document.querySelector('.sidebar').getBoundingClientRect();
      const target = node.getBoundingClientRect();
      const rect = lens.getBoundingClientRect();
      const style = getComputedStyle(lens);
      return { x: rect.x, y: rect.y, targetY: target.y, targetHeight: target.height,
        width: rect.width, height: rect.height, filter: style.backdropFilter,
        inside: rect.x >= rail.x && rect.right <= rail.right + 1 && rect.y >= rail.y && rect.bottom <= rail.bottom + 1,
        passive: style.pointerEvents === 'none' && node.contains(document.elementFromPoint(target.x + target.width / 2, target.y + target.height / 2)) };
    }, selector);
    await nav(1);
    const home = '.navigation .nav-item:nth-child(1)';
    await waitFor(label + ' lens at Home', async () => { const m = await getRailLens(home); return Math.abs(m.y - m.targetY) < 1; });
    const first = await getRailLens(home);
    assert.ok(first.inside && first.passive && first.filter.includes('luma-rail-refraction'), JSON.stringify({ label, ...first }));
    const destination = '.sidebar-shortcuts .radio-shortcut';
    const moving = await run(async selector => {
      const lens = document.querySelector('.sidebar-glass-lens');
      const button = document.querySelector(selector);
      const start = lens.getBoundingClientRect().y;
      button.click();
      for (let frame = 0; frame < 60; frame++) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        const animation = lens.getAnimations().find(item => item.transitionProperty === 'transform');
        const end = button.getBoundingClientRect().y;
        if (animation) {
          animation.pause();
          animation.currentTime = 125;
          const y = lens.getBoundingClientRect().y;
          animation.play();
          if (y > start + 2 && y < end - 2) return { moved: true, start, y, end };
        }
      }
      return { moved: false, start, y: lens.getBoundingClientRect().y, end: button.getBoundingClientRect().y,
        transition: getComputedStyle(lens).transitionDuration, selected: button.getAttribute('aria-current') };
    }, destination);
    assert.ok(moving.moved, label + ' glass moves vertically from Home to Radio: ' + JSON.stringify(moving));
    await waitFor(label + ' lens at Radio', async () => {
      const m = await getRailLens(destination);
      return Math.abs(m.y - m.targetY) < 1 && Math.abs(m.height - m.targetHeight) < 1;
    });
    const arrived = await getRailLens(destination);
    assert.ok(arrived.inside && arrived.passive, JSON.stringify({ label, ...arrived }));
    if (label === 'ocean' && process.env.LUMA_RAIL_PREVIEW === '1') {
      await writeFile(join(root, 'luma-ocean-sidebar-lens.png'), (await win.webContents.capturePage()).toPNG());
    }
    if (label === 'ocean') {
      const selector = '.sidebar-collapse';
      await click(selector);
      await waitFor('compact rail', () => has('.app-shell[data-sidebar="compact"]'));
      await waitFor('lens inside collapsed rail', async () => {
        const m = await getRailLens(destination);
        return m.inside && m.passive && m.width < arrived.width && Math.abs(m.y - m.targetY) < 1;
      });
      await click(selector);
      await waitFor('expanded rail restored', () => has('.app-shell[data-sidebar="expanded"]'));
    }
    win.setSize(620, 520);
    await waitFor(label + ' sidebar lens hidden in compact navigation', async () =>
      (await material()).width === 620 && await run(() => getComputedStyle(document.querySelector('.sidebar-glass-lens')).display === 'none'));
  };
  await checkWideLens('macOS');
  const checkHub = async (label) => {
    await nav(1);
    await click('.hub-tabs [data-home-tab="home"]');
    await waitFor(label + ' Home lens start', () => has('.hub-tabs[data-glass-selection="home"]'));
    await waitFor(label + ' Home lens settled', () => run(() => {
      const tabs = document.querySelector('.hub-tabs');
      const active = tabs.querySelector('[aria-current="page"]');
      const lens = getComputedStyle(tabs, '::before');
      const matrix = new DOMMatrix(lens.transform);
      return Math.abs(matrix.m41 - active.offsetLeft) < 1;
    }));
    const sweep = await run(async () => {
      const tabs = document.querySelector('.hub-tabs');
      const active = tabs.querySelector('[aria-current="page"]');
      const target = tabs.querySelector('[data-home-tab="mine"]');
      const start = active.offsetLeft, end = target.offsetLeft;
      target.click();
      for (let frame = 0; frame < 60; frame++) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        const animation = tabs.getAnimations({ subtree: true }).find(item => item.transitionProperty === 'transform');
        if (animation) {
          animation.pause();
          animation.currentTime = 110;
          const lens = getComputedStyle(tabs, '::before');
          const x = new DOMMatrix(lens.transform).m41;
          animation.play();
          if (x > start + 1 && x < end - 1) return {
            x, passive: lens.pointerEvents === 'none', optical: lens.backdropFilter.includes('luma-rail-refraction'),
            tabs: tabs.querySelectorAll('button[data-home-tab]').length,
          };
        }
      }
      const lens = getComputedStyle(tabs, '::before');
      return { start, end, position: new DOMMatrix(lens.transform).m41, transition: lens.transitionDuration, selection: tabs.dataset.glassSelection };
    });
    assert.ok(sweep?.passive && sweep.optical && sweep.tabs === 5, JSON.stringify({ label, sweep }));
    await waitFor(label + ' Mine lens settled', () => run(() => {
      const tabs = document.querySelector('.hub-tabs');
      const active = tabs.querySelector('[data-home-tab="mine"][aria-current="page"]');
      if (!active) return false;
      const lens = getComputedStyle(tabs, '::before');
      return Math.abs(new DOMMatrix(lens.transform).m41 - active.offsetLeft) < 1
        && Math.abs(parseFloat(lens.width) - active.offsetWidth) < 1;
    }));
    if (label === 'ocean' && process.env.LUMA_HUB_PREVIEW === '1') {
      await writeFile(join(root, 'luma-ocean-home-lens.png'), (await win.webContents.capturePage()).toPNG());
    }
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
    const footer = await run(() => [...document.querySelectorAll('.sidebar-footer :is(.add-button, .sidebar-diagnostic)')].map(button => {
      const style = getComputedStyle(button);
      const glare = getComputedStyle(button, '::before');
      const box = button.getBoundingClientRect();
      return { clear: style.backdropFilter.includes('blur(') && style.backgroundImage.includes('linear-gradient'),
        rounded: parseFloat(style.borderTopLeftRadius) >= 14, reflected: glare.backgroundImage.includes('radial-gradient'),
        passive: glare.pointerEvents === 'none', hit: button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)) };
    }));
    assert.equal(footer.length, 2);
    assert.ok(footer.every(button => Object.values(button).every(Boolean)), JSON.stringify({ label, footer }));
    if (label === 'ocean') {
      const cd = win.webContents.debugger;
      cd.attach('1.3');
      try {
        await cd.sendCommand('DOM.enable');
        await cd.sendCommand('CSS.enable');
        const { root: document } = await cd.sendCommand('DOM.getDocument');
        const { nodeId } = await cd.sendCommand('DOM.querySelector', { nodeId: document.nodeId, selector: '.sidebar-footer .add-button' });
        await cd.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] });
        await waitFor('import button light follows hover', () => run(() => {
          const s = getComputedStyle(document.querySelector('.sidebar-footer .add-button'), '::before');
          return Number(s.opacity) > .9 && parseFloat(s.backgroundPosition) === 0;
        }));
        await click('.sidebar-footer .sidebar-diagnostic');
        await waitFor('diagnostics active shine', () => run(() => {
          const button = document.querySelector('.sidebar-footer .sidebar-diagnostic');
          return button.getAttribute('aria-current') === 'page' && Number(getComputedStyle(button, '::before').opacity) > .9;
        }));
        if (process.env.LUMA_FOOTER_PREVIEW === '1') {
          await click('.nav-group .nav-item:nth-child(1)');
          await waitFor('home before footer capture', () => has('.hub-tabs'));
          await writeFile(join(root, 'luma-sidebar-glass-actions.png'), (await win.webContents.capturePage()).toPNG());
        }
        await cd.sendCommand('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
      } finally {
        cd.detach();
      }
    }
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
    await waitFor('static reduced-motion lens at Home', () => run(() => {
      const lens = document.querySelector('.glass-nav-lens');
      const current = document.querySelector('.nav-group .nav-item[aria-current="page"]');
      return getComputedStyle(lens).transitionDuration === '0s' &&
        Math.abs(lens.getBoundingClientRect().x + lens.getBoundingClientRect().width / 2 - current.getBoundingClientRect().x - current.getBoundingClientRect().width / 2) < 1;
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
  for (const width of [620, 699, 700, 701, 1079, 1080, 1440]) {
    win.setSize(width, 520);
    await waitFor('window ' + width, async () => (await material()).width === width);
    const m = await material();
    assert.equal(m.height, 520);
    assert.ok(m.rounded && m.flatLabels && m.buttonsFit && m.filter.includes('contrast'), JSON.stringify(m));
    assert.ok(m.under >= (width <= 700 ? 195 : 64), JSON.stringify(m));
    const inset = width <= 700 ? m.compactInset : 10;
    assert.ok(inset >= 10 && Math.abs(m.leftGap - inset) < 1 && Math.abs(m.rightGap - inset) < 1, JSON.stringify(m));
    if (width <= 700) {
      assert.equal(m.navFilter, m.filter);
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
  assert.ok((await material()).under >= 195);
  await nav(4);
  await waitFor('menu present', () => has('.menu-page'));
  assert.ok((await material()).under >= 195);
  await click('.title-bar .radio-title');
  await waitFor('radio present', () => has('.radio-shelves .station-tile'));
  assert.ok((await material()).under >= 195);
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
    for (const width of [620, 700, 701, 1080, 1440]) {
      win.setSize(width, 520);
      await waitFor(theme + ' window ' + width, async () => (await material()).width === width);
      const m = await material();
      const inset = width <= 700 ? m.compactInset : 10;
      assert.ok(m.rounded && m.filter.includes('contrast') && m.navFilter === m.filter
        && m.flatLabels && m.buttonsFit && Math.abs(m.leftGap - inset) < 1 && Math.abs(m.rightGap - inset) < 1, JSON.stringify({ theme, ...m }));
      assert.ok(m.under >= (width <= 700 ? 195 : 64), JSON.stringify({ theme, ...m }));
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
      await waitFor(theme + ' settled highlight ' + index, () => run(selector => {
        const tab = document.querySelector(selector);
        const glyph = getComputedStyle(tab.querySelector('.nav-glyph'));
        const lens = document.querySelector('.glass-nav-lens');
        const a = lens.getBoundingClientRect(), b = tab.getBoundingClientRect();
        return Math.abs(a.x + a.width / 2 - b.x - b.width / 2) < 1 &&
          getComputedStyle(lens).opacity === '1' && glyph.backgroundColor === 'rgba(0, 0, 0, 0)' &&
          glyph.backgroundImage === 'none' && glyph.boxShadow === 'none';
      }, current));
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
  console.log('All four tinted themes: 20 window/theme combinations, scroll underlay, balanced insets, last tile clearance, 44 px compact controls, color, four active tabs per theme and individual toggles passed.');
  console.log('Windows glass: seven widths; two glass capsules, glass buttons, Favorites and Library scroll, Search, Menu, Radio, local play/pause, queue and glass toggle passed.');
  app.exit(0);
} catch (error) {
  console.error(error);
  app.exit(1);
}

}
void smoke();

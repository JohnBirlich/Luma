import { dialog, net, session, WebContentsView } from 'electron';
import type { BrowserWindow } from 'electron';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { LEGACY_VK_SESSION } from '../src/shared/vk.js';
import { proxyRules, vkMusicUrlFor } from '../src/shared/labs.js';
import type { LabSettings } from '../src/shared/labs.js';
import { VK_SITE_PARTITION, VK_TRANSPORT, readVkCollection, readVkCollectionName, readVkNowPlaying, readVkTrackId, vkArtworkPixels, vkArtworkUrl, vkHistoryLink, vkMusicPage, vkSeekRatio, vkSignInPage, vkSignInUrl, vkSiteEntry, vkSiteUrl, vkViewBounds, withVkDomain } from '../src/shared/vk-site.js';
import type { VkHistoryFeedbackResult, VkNowPlaying, VkPlaybackAction, VkSiteState } from '../src/shared/vk-site.js';
import { mountGuestSurface, parkGuestSurface } from './guest-surface.js';
import { vkAppearanceScript } from './vk-appearance.js';
import { inspectVkPlayer, inspectVkProfile } from './vk-player.js';
import { inspectVkHistoryFeedback } from './vk-history-action.js';
import type { VkHistoryProbe } from './vk-history-action.js';
import { inspectVkAlbum, inspectVkCollection } from './vk-collection.js';
import { fetchVkArtwork, readVkPageCover } from './vk-artwork.js';
import type { VkArtwork } from './vk-artwork.js';
import { vkCoverKey } from './vk-cover-cache.js';
import type { VkCoverCache } from './vk-cover-cache.js';

import { readProviderCommandRequest } from '../src/shared/provider-command.js';
import type { ProviderCommandRequest, ProviderCommandResult } from '../src/shared/provider-command.js';
import { ProviderCommandGate, commandLane, commandScript } from './provider-command.js';

interface CurrentCover { key: string; id: string; cancel: AbortController; image?: VkArtwork }

interface VkView {
  id: number; owner: BrowserWindow; view: WebContentsView; entry: string; slot?: Electron.Rectangle; layoutSerial: number; foreground: boolean;
  windowVisible: boolean; minimized: boolean;
  state: VkSiteState; revision: number; reading: boolean; confirming: boolean; qrStarted: boolean; returnToEntry: boolean; unbind(): void;
  cover?: CurrentCover;
  // A sent click with no observable change invalidates that reading until
  // the service reports a different value or the track changes.
  uncertain?: { title: string; artist: string; link?: string; repeat?: VkNowPlaying['repeat']; shuffle?: boolean };
  historyOperation?: AbortController;
  poll?: ReturnType<typeof setInterval>; timer?: ReturnType<typeof setTimeout>;
  /** How often the profile name was asked for in this document. */
  profileNameTries: number; profileTimer?: ReturnType<typeof setTimeout>;
}
const world = 1481;
const preload = fileURLToPath(new URL('./vk-media-preload.cjs', import.meta.url));
// The page-side adapter accepts only fixed action names and a bounded fraction, never script from the renderer.
const playback = (action?: VkPlaybackAction | 'seek', ratio?: number, useElement = false) =>
  `globalThis.__lumaVkPlayback?.(...${JSON.stringify([action, ratio, useElement])})`;

export class VkSite {
  private active?: VkView;
  private isolated?: Electron.Session;
  private resetting = false;
  /** Cover keys already written to disk and therefore safe to publish. */
  private readonly cached = new Set<string>();

  constructor(private readonly covers?: VkCoverCache, private readonly lab?: { readonly value: LabSettings }) {}

  private get settings(): LabSettings {
    return this.lab?.value ?? { vkDomain: 'vk.ru', proxy: { enabled: false, host: '', port: '' } };
  }

  /** The experimental proxy applies to the VK profile only, never to Luma's own requests. */
  private applyProxy() {
    const rules = proxyRules(this.settings.proxy);
    void this.partition().setProxy(rules ? { proxyRules: rules } : { mode: 'direct' }).catch(() => {});
  }

  artwork(id: string) {
    const active = this.active;
    if (active?.cover?.id === id && this.musicPageReady(active)) return active.cover.image;
  }

  private dropCover(active: VkView) {
    active.cover?.cancel.abort();
    active.cover = undefined;
  }

  private publishTrack(active: VkView, track: VkNowPlaying | undefined, engaged: boolean | undefined, candidates: unknown) {
    // Sharpest first: the page reports every rendition it can see, including the
    // small thumbnail it happens to draw, and the largest one is the one to keep.
    const urls = engaged && track?.title && Array.isArray(candidates)
      ? [...new Set(candidates.slice(0, 12).flatMap(value => vkArtworkUrl(value) ?? []))]
        .map((url, index) => ({ url, index, pixels: vkArtworkPixels(url) }))
        .sort((a, b) => b.pixels - a.pixels || a.index - b.index)
        .slice(0, 4).map(({ url }) => url) : [];
    const key = urls.length ? JSON.stringify([track?.title, track?.artist, urls]) : '';
    if (key !== (active.cover?.key ?? '')) {
      this.dropCover(active);
      if (key) {
        const cover: CurrentCover = { key, id: randomUUID(), cancel: new AbortController() };
        active.cover = cover;
        void this.loadCover(active, cover, urls);
      }
    }
    this.publish(active, { track, engaged, playbackReadAt: Date.now(), cover: active.cover?.image ? `luma://app/media/vk-cover/${active.cover.id}` : undefined });
  }

  private async loadCover(active: VkView, cover: CurrentCover, urls: string[]) {
    const signal = AbortSignal.any([cover.cancel.signal, AbortSignal.timeout(6_000)]);
    for (const src of urls) {
      // A cover stored by an earlier listen is already on disk; asking VK again would
      // only delay the image and depend on a signed address that may have expired.
      const known = vkCoverKey(src);
      const stored = this.cached.has(known) ? await this.coverBytes(known) : undefined;
      if (stored) {
        if (signal.aborted || active.cover !== cover || !this.musicPageReady(active)) return;
        cover.image = stored;
        this.publish(active, { cover: `luma://app/media/vk-cover/${cover.id}` });
        const current = active.state.track;
        if (current) this.publish(active, { track: { ...current, artwork: known } });
        return;
      }
      const image = await fetchVkArtwork(net.fetch, src, signal);
      if (signal.aborted || active.cover !== cover || !this.musicPageReady(active)) return;
      if (!image) continue;
      // Store first: a saved listen may ask for this key the moment it is
      // published, and a 404 would only recover after the section re-mounted.
      const key = vkCoverKey(src);
      await this.covers?.put(key, image);
      if (signal.aborted || active.cover !== cover || !this.musicPageReady(active)) return;
      cover.image = image;
      if (this.covers) this.cached.add(key);
      const track = active.state.track;
      if (this.cached.has(key) && track) this.publish(active, { track: { ...track, artwork: key } });
      this.publish(active, { cover: `luma://app/media/vk-cover/${cover.id}` });
      return;
    }
  }

  private coverBytes(key: string) {
    return this.covers?.get(key);
  }

  /**
   * A saved listen keeps only a cover key, so an entry recorded before its cover was
   * read — or one whose file was swept — is resolved here from the track's own VK
   * page. The caller only ever receives the opaque key.
   */
  async coverFor(owner: BrowserWindow, link: unknown) {
    const url = vkHistoryLink(link);
    if (!url || !this.covers || owner.isDestroyed()) return;
    const signal = AbortSignal.timeout(8_000);
    try {
      const response = await this.partition().fetch(url, { credentials: 'include', signal, redirect: 'follow',
        headers: { Accept: 'text/html' } });
      if (!response.ok || !response.body) return;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let html = '';
      try {
        while (html.length < 300_000) {
          const { value, done } = await reader.read();
          if (done) break;
          html += decoder.decode(value, { stream: true });
          if (/<\/head>/i.test(html)) break;
        }
      } finally { void reader.cancel().catch(() => {}); }
      const source = readVkPageCover(html);
      if (!source) return;
      const key = vkCoverKey(source);
      if (this.cached.has(key)) return key;
      const image = await fetchVkArtwork(net.fetch, source, signal);
      if (!image) return;
      await this.covers.put(key, image);
      this.cached.add(key);
      return key;
    } catch { /* A page without a public cover leaves the row as it was. */ }
  }

  /** Covers left on disk by earlier launches are publishable without a request. */
  async warmCovers() {
    for (const key of await this.covers?.keys() ?? []) this.cached.add(key);
  }

  private partition() {
    if (!this.isolated) {
      const isolated = this.isolated = session.fromPartition(VK_SITE_PARTITION);
      isolated.setPermissionRequestHandler((_contents, _permission, reply) => reply(false));
      isolated.setPermissionCheckHandler(() => false);
      isolated.on('will-download', (event) => event.preventDefault());
    }
    return this.isolated;
  }

  private publish(active: VkView, change: Partial<VkSiteState>) {
    if (this.active !== active || active.owner.isDestroyed() || active.owner.webContents.isDestroyed()) return;
    const next = { ...active.state, ...change };
    if (JSON.stringify(next) === JSON.stringify(active.state)) return;
    active.state = next;
    active.owner.webContents.send('vk-site:state', active.id, next);
  }

  private layoutView(active: VkView, value: unknown) {
    if (active.view.webContents.isDestroyed()) return;
    const [w, h] = active.owner.getContentSize();
    active.slot = vkViewBounds(value, active.owner.webContents.getZoomFactor(), w, h);
    this.visibility(active);
  }

  private inForeground(active: VkView) {
    return active.foreground && active.windowVisible && !active.minimized;
  }

  private visibility(active: VkView) {
    const { owner, view, slot } = active, contents = view.webContents;
    if (owner.isDestroyed() || contents.isDestroyed()) return;
    const show = this.inForeground(active) && !!slot && !active.confirming && active.state.phase === 'ready';
    const current = view.getBounds();
    // Never use the native view as the source for remount: it may have retained
    // an older width during navigation or a hidden catalogue/history operation.
    const changed = slot && (slot.x !== current.x || slot.y !== current.y
      || slot.width !== current.width || slot.height !== current.height);
    if (show) {
      if (changed || !owner.contentView.children.includes(view)) mountGuestSurface(owner, view, slot);
    } else {
      parkGuestSurface(owner, view);
      // Loading still needs a nonzero viewport for the first player snapshot.
      if (changed) view.setBounds(slot);
    }
    // Only the already-selected, verified music document can outlive its native slot.
    contents.setAudioMuted(!this.musicReady(active) || !(show || active.state.engaged));
  }

  layout(owner: BrowserWindow, id: unknown, value: unknown, foreground: unknown, serial: unknown) {
    const active = this.active;
    if (!active || active.id !== id || active.owner !== owner || typeof foreground !== 'boolean'
      || typeof serial !== 'number' || !Number.isSafeInteger(serial) || serial <= active.layoutSerial) return;
    active.layoutSerial = serial;
    if (!foreground && active.foreground) {
      // A page that has not finished loading keeps working in the background: dropping
      // it here meant every return to the tab started the whole VK catalogue again.
      if (active.state.phase !== 'loading' && !this.musicPageReady(active)) { this.dispose(active); return; }
      // Catch the first play even if the listener immediately switches to Now Playing.
      void this.readTrack(active);
    }
    active.foreground = foreground;
    this.layoutView(active, foreground ? value : null);
  }

  private applyAppearance(active: VkView, early = false) {
    const contents = active.view.webContents;
    if (contents.isDestroyed()) return;
    // A fresh document has no state yet; its own address is enough to know whether the
    // sheet belongs there, and styling it now keeps VK's own chrome from ever painting.
    if (!early && active.state.phase !== 'ready') return;
    const href = contents.getURL();
    const page = vkSiteUrl(href);
    const signIn = early ? (page ? vkSignInPage(page) : false) : active.state.signIn;
    const code = vkAppearanceScript(href, signIn);
    if (code) void contents.executeJavaScriptInIsolatedWorld(world, [{ code }]).catch(() => {});
  }

  close(owner?: BrowserWindow, id?: unknown) {
    const active = this.active;
    if (!active || (owner && (active.owner !== owner || active.id !== id))) return;
    this.dispose(active);
  }

  private dispose(active: VkView, announce = true) {
    active.historyOperation?.abort();
    this.dropCover(active);
    if (announce) this.publish(active, { phase: 'closed', track: undefined, engaged: undefined, cover: undefined });
    this.active = undefined;
    active.unbind();
    clearTimeout(active.timer);
    clearTimeout(active.profileTimer);
    clearInterval(active.poll);
    const { owner: parent, view } = active;
    if (!parent.isDestroyed()) parkGuestSurface(parent, view);
    const contents = view.webContents;
    if (!contents.isDestroyed()) { contents.setAudioMuted(true); contents.close({ waitForBeforeUnload: false }); }
  }

  private fail(active: VkView) {
    if (this.active !== active) return;
    active.historyOperation?.abort();
    clearTimeout(active.timer);
    if (!active.foreground) { this.dispose(active); return; }
    this.dropCover(active);
    this.publish(active, { phase: 'failed', track: undefined, engaged: undefined, cover: undefined });
    this.visibility(active);
  }

  private navigate(active: VkView, url: string) {
    if (this.active !== active || !vkSiteUrl(url) || active.view.webContents.isDestroyed()) return;
    void active.view.webContents.loadURL(withVkDomain(url, this.settings.vkDomain) ?? url).catch((error: unknown) => {
      if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ERR_ABORTED')) this.fail(active);
    });
  }

  open(owner: BrowserWindow, id: unknown, url: unknown, bounds: unknown) {
    if (this.resetting || typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 || !vkSiteEntry(url) || owner.isMinimized()) throw new Error('VK view is unavailable');
    this.close();
    // The experimental domain switch and proxy are applied before the first request.
    const entry = withVkDomain(url, this.settings.vkDomain) ?? url;
    this.applyProxy();
    const view = new WebContentsView({ webPreferences: { preload, session: this.partition(), nodeIntegration: false, nodeIntegrationInSubFrames: false,
      contextIsolation: true, sandbox: true, webSecurity: true, webviewTag: false, disableHtmlFullscreenWindowResize: true,
      backgroundThrottling: false } });
    view.setBackgroundColor('#171820');
    const contents = view.webContents;
    const close = () => this.close(owner, id);
    const navigation = (event: Electron.Event & { isMainFrame: boolean; isSameDocument: boolean }) => { if (event.isMainFrame && !event.isSameDocument) close(); };
    const syncWindow = () => {
      if (this.active !== active) return;
      if (!active.windowVisible || active.minimized) active.historyOperation?.abort();
      if ((!active.windowVisible || active.minimized) && !active.state.engaged) close();
      else this.visibility(active);
    };
    // The native event can arrive before synchronous window queries reflect the change.
    const minimize = () => { active.minimized = true; syncWindow(); };
    const restore = () => { active.minimized = false; syncWindow(); };
    const hide = () => { active.windowVisible = false; syncWindow(); };
    const show = () => { active.windowVisible = true; syncWindow(); };
    const active: VkView = { id, owner, view, entry, layoutSerial: 0, foreground: true, revision: 0, reading: false, confirming: false, qrStarted: false, returnToEntry: false,
      profileNameTries: 0,
      windowVisible: owner.isVisible(), minimized: false,
      state: { host: '', phase: 'loading', back: false, signIn: false }, unbind() {
        owner.removeListener('minimize', minimize);
        owner.removeListener('hide', hide);
        owner.removeListener('restore', restore);
        owner.removeListener('show', show);
        owner.removeListener('closed', close);
        if (!owner.isDestroyed() && !owner.webContents.isDestroyed()) owner.webContents.removeListener('did-start-navigation', navigation);
      } };
    this.active = active;
    const guard = (event: Electron.Event & { isMainFrame: boolean; url: string }) => {
      const subframe = /^https:\/\/|^about:(?:blank|srcdoc)$/i.test(event.url);
      if (!(event.isMainFrame ? vkSiteUrl(event.url) : subframe)) event.preventDefault();
    };
    contents.on('will-frame-navigate', guard);
    contents.on('will-redirect', guard);
    contents.on('will-attach-webview', (event) => event.preventDefault());
    contents.setWindowOpenHandler(({ url: dest, postBody }) => {
      if (!postBody && vkSiteUrl(dest)) setImmediate(() => this.navigate(active, dest));
      return { action: 'deny' };
    });
    let committedRevision: number | undefined;
    let processingRevision: number | undefined;
    const readyDocument = () => {
      if (this.active !== active || active.state.phase !== 'loading' || committedRevision !== active.revision
        || processingRevision === active.revision) return;
      processingRevision = active.revision;
      void this.readyPage(active);
    };
    contents.on('did-start-navigation', ({ isMainFrame, isSameDocument, url: dest }) => {
      if (!isMainFrame || isSameDocument || this.active !== active) return;
      // The start event can precede the navigation guard. A blocked external link
      // leaves the existing document and its playback in place, not in "loading".
      const safe = vkSiteUrl(dest);
      if (!safe) return;
      // Don't load a new page silently over the retained session (in particular, a login page).
      if (!this.inForeground(active) && !active.historyOperation) { this.dispose(active); return; }
      clearTimeout(active.timer);
      active.revision++;
      committedRevision = undefined;
      active.uncertain = undefined;
      this.dropCover(active);
      this.publish(active, { phase: 'loading', host: safe.hostname, signIn: vkSignInPage(safe), track: undefined, engaged: undefined, cover: undefined });
      this.visibility(active);
      const revision = active.revision;
      active.timer = setTimeout(() => {
        if (this.active !== active || active.revision !== revision || contents.isDestroyed()) return;
        if (committedRevision === revision) { readyDocument(); return; }
        contents.stop();
        this.fail(active);
      }, 18_000);
    });
    contents.on('did-navigate', (_event, dest, status) => {
      if (this.active === active && vkSiteUrl(dest) && status >= 200 && status < 400) committedRevision = active.revision;
    });
    contents.on('did-navigate-in-page', (_event, _url, main) => {
      if (!main || this.active !== active) return;
      active.revision++;
      this.visibility(active);
      if (active.state.phase === 'ready') void this.readyPage(active, true);
    });
    // Style each new document as soon as it exists: waiting for the whole catalogue
    // meant a visible flash of VK's own header and a reflow on every visit.
    contents.on('dom-ready', () => {
      if (this.active !== active) return;
      const url = contents.getURL();
      if (vkMusicPage(url)) this.applyAppearance(active, true);
      readyDocument();
    });
    contents.on('did-finish-load', () => {
      if (this.active !== active || active.state.phase !== 'loading' || !vkSiteUrl(contents.getURL())) return;
      committedRevision = active.revision;
      readyDocument();
    });
    contents.on('did-fail-load', (_event, code, _description, _dest, main) => { if (main && code !== -3) this.fail(active); });
    contents.on('render-process-gone', () => this.fail(active));
    contents.on('media-started-playing', () => void this.readTrack(active));
    contents.on('media-paused', () => void this.readTrack(active));
    owner.on('minimize', minimize).on('restore', restore).on('hide', hide).on('show', show);
    owner.once('closed', close);
    owner.webContents.on('did-start-navigation', navigation);
    this.layoutView(active, bounds);
    this.navigate(active, url);
    active.poll = setInterval(() => void this.readTrack(active), 500);
  }

  private startQr(active: VkView) {
    const login = vkSignInUrl(active.entry);
    if (!login || active.qrStarted) return false;
    active.qrStarted = active.returnToEntry = true;
    this.navigate(active, login);
    return true;
  }

  /**
   * The signed-in profile's display name, read from VK's own profile block. It is asked
   * for once per document and quietly retried while VK renders its shell lazily.
   */
  private async readProfile(active: VkView) {
    if (this.active !== active || active.state.user || active.profileNameTries >= 3) return;
    const contents = active.view.webContents;
    if (contents.isDestroyed()) return;
    const tries = ++active.profileNameTries;
    const name = await contents.executeJavaScriptInIsolatedWorld(world, [{ code: inspectVkProfile() }]).catch(() => '');
    if (this.active !== active || contents.isDestroyed() || active.state.signIn) return;
    if (typeof name === 'string' && name) { this.publish(active, { user: name }); return; }
    // VK mounts its shell late; two more looks are enough for the profile block.
    if (tries < 3) active.profileTimer = setTimeout(() => void this.readProfile(active), 1_500);
  }

  private async readyPage(active: VkView, inPage = false) {
    const contents = active.view.webContents;
    if (this.active !== active || contents.isDestroyed() || active.state.phase === 'failed') return;
    clearTimeout(active.timer);
    const safe = vkSiteUrl(contents.getURL());
    if (!safe) { this.fail(active); return; }
    const revision = active.revision;
    const music = vkMusicPage(safe.href);
    let signIn = vkSignInPage(safe);
    if (music && !signIn) {
      // Electron can defer guest scripts while resources load. Don't keep an already
      // committed document hidden; the normal track poll can recognize sign-in later.
      const snapshot = await Promise.race([
        contents.executeJavaScriptInIsolatedWorld(world, [{ code: inspectVkPlayer() }]).catch(() => undefined),
        delay(1_000).then(() => undefined),
      ]);
      if (!this.isLive(active, revision)) return;
      signIn = snapshot?.signedOut === true;
    }
    if ((!music || signIn) && !this.inForeground(active) && !active.historyOperation) {
      this.dispose(active); return;
    }
    // Let VK handle security checks as-is. Only choose QR on a recognized signed-out
    // landing page, once per view. Returning accounts load their music link directly.
    if (signIn && !/^\/(?:authcheck|challenge|captcha)(?:[./]|$)/i.test(safe.pathname) && this.startQr(active)) return;
    if (!signIn && active.returnToEntry && (music || safe.pathname === '/feed')) {
      active.returnToEntry = false;
      // VK usually follows `to`. Preserve an explicit track, playlist or search if it
      // instead returns to the feed or generic audio page. Load a fresh document when
      // an auth page becomes music via SPA navigation, for the early player observer.
      if (inPage || safe.pathname === '/feed' || (safe.href !== active.entry && safe.pathname === '/audio' && !safe.search)) {
        this.navigate(active, active.entry);
        return;
      }
    }
    if (!music || signIn) this.dropCover(active);
    this.publish(active, { phase: 'ready', host: safe.hostname, signIn, back: contents.navigationHistory.canGoBack(),
      ...((!music || signIn) && { track: undefined, engaged: undefined, cover: undefined }) });
    this.applyAppearance(active);
    this.visibility(active);
    if (!signIn) void this.readProfile(active);
    void this.readTrack(active);
  }

  private isLive(active: VkView, revision: number) {
    return this.active === active && !active.view.webContents.isDestroyed() && active.revision === revision && active.state.phase !== 'failed';
  }

  private musicPageReady(active: VkView) {
    const contents = active.view.webContents;
    return this.active === active && active.state.phase === 'ready' && !active.state.signIn && !contents.isDestroyed() && vkMusicPage(contents.getURL());
  }

  private musicReady(active: VkView) {
    return !active.confirming && this.musicPageReady(active);
  }

  private async readTrack(active: VkView) {
    if (!this.musicReady(active) || !(active.foreground || active.state.engaged) || active.reading) return;
    const contents = active.view.webContents;
    // Chromium defers injected scripts during a main-frame load. Poll after it stops
    // rather than adding a pending callback on each tick while assets stall.
    if (contents.isLoadingMainFrame()) return;
    active.reading = true;
    const revision = active.revision;
    try {
      let timer: number | ReturnType<typeof setTimeout> | undefined;
      const answer = await Promise.race([
        Promise.all([
          contents.executeJavaScriptInIsolatedWorld(world, [{ code: inspectVkPlayer() }]),
          contents.executeJavaScript(playback()).catch(() => undefined),
        ]),
        new Promise<undefined>((resolve) => { timer = setTimeout(resolve, 4_000); }),
      ]).finally(() => clearTimeout(timer));
      if (!answer) return;
      const [snapshot, media] = answer;
      if (!this.musicReady(active) || active.revision !== revision) return;
      if (snapshot?.signedOut === true) {
        if (!this.inForeground(active)) { this.dispose(active); return; }
        this.dropCover(active);
        this.publish(active, { signIn: true, track: undefined, engaged: undefined, cover: undefined });
        this.visibility(active);
        this.applyAppearance(active);
        this.startQr(active);
        return;
      }
      // A saved listen keeps an opaque key into the bounded cover cache, so no
      // VK address ever leaves this process. Only cached keys are published.
      const source = Array.isArray(snapshot?.artwork) ? snapshot.artwork.map(vkArtworkUrl).find(Boolean) : undefined;
      const key = source && vkCoverKey(source);
      const cover = key && this.cached.has(key) ? key : undefined;
      const visible = readVkNowPlaying({ ...snapshot, artwork: cover });
      const track = snapshot && readVkNowPlaying({ ...visible,
        playing: typeof media?.playing === 'boolean' ? media.playing : visible?.playing,
        previous: media?.previous === true || visible?.previous, toggle: media?.toggle === true || visible?.toggle,
        next: media?.next === true || visible?.next,
        timeline: media?.timeline?.seek || !visible?.timeline ? media?.timeline : visible.timeline,
        volume: media?.muted === true ? 0 : visible?.volume ?? media?.volume,
        canMute: snapshot.canMute === true || media?.canMute === true,
      });
      // Preserve feedback display for the same track between polls. Queue modes
      // are actionable only while the guest can currently read their state.
      const previous = active.state.track;
      if (track && previous && previous.title === track.title && previous.artist === track.artist) {
        track.favorite ??= previous.favorite;
        track.liked ??= previous.liked;
        track.disliked ??= previous.disliked;
        track.canMute ||= previous.canMute;
      }
      const uncertain = active.uncertain;
      if (track && uncertain) {
        if (track.title !== uncertain.title || track.artist !== uncertain.artist || track.link !== uncertain.link) {
          active.uncertain = undefined;
        } else {
          for (const mode of ['shuffle', 'repeat'] as const) {
            if (uncertain[mode] === undefined || track[mode] === undefined) continue;
            if (track[mode] !== uncertain[mode]) delete uncertain[mode];
            else track[mode === 'shuffle' ? 'shuffleUnconfirmed' : 'repeatUnconfirmed'] = true;
          }
        }
      }
      const engaged = track?.playing ? true : active.state.engaged;
      if (!active.foreground && !engaged && !active.historyOperation) { this.dispose(active); return; }
      this.publishTrack(active, track, engaged, snapshot?.artwork);
      this.visibility(active);
    } catch {
      // Navigation can replace the frame before the read finishes.
      if (this.isLive(active, revision) && !active.foreground && !active.state.engaged && !active.historyOperation) this.dispose(active);
    }
    finally { active.reading = false; }
  }

  /**
   * Set a history mark on a canonical recording. The exact-track proof and the
   * only allowed mutation are co-located in the guest; the host never converts
   * an arbitrary current player's toggle or an unverified click into success.
   */
  async setHistoryFeedback(owner: BrowserWindow, viewId: unknown, requestedId: unknown, action: unknown): Promise<VkHistoryFeedbackResult> {
    const active = this.active, contents = active?.view.webContents;
    const id = readVkTrackId(requestedId);
    if (!id || (action !== 'favorite' && action !== 'dislike') || this.resetting ||
      !active || active.owner !== owner || active.id !== viewId || !contents || contents.isDestroyed() ||
      !active.windowVisible || active.minimized) return 'unavailable';

    active.historyOperation?.abort();
    const operation = new AbortController();
    const token = randomUUID();
    active.historyOperation = operation;
    const deadline = Date.now() + 14_000;
    const signal = AbortSignal.any([operation.signal, AbortSignal.timeout(14_000)]);
    let dispatched = false;
    const current = () => this.active === active && active.historyOperation === operation
      && !contents.isDestroyed() && !this.resetting && active.windowVisible && !active.minimized && !signal.aborted;
    const aborted = () => operation.signal.aborted || this.active !== active ? 'cancelled' : dispatched ? 'not-confirmed' : 'unavailable';
    const wait = (ms: number) => delay(ms, undefined, { signal });
    const bounded = <T>(task: Promise<T>) => new Promise<T>((resolve, reject) => {
      if (signal.aborted) { void task.catch(() => {}); reject(signal.reason); return; }
      const cancel = () => reject(signal.reason);
      signal.addEventListener('abort', cancel, { once: true });
      void task.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel));
    });
    try {
      if (!active.slot) {
        const [width, height] = owner.getContentSize();
        active.view.setBounds({ x: 0, y: 0, width: Math.max(1024, width), height: Math.max(720, height) });
      }
      while (current() && active.state.phase === 'loading') await wait(100);
      if (!current()) return aborted();
      if (active.state.signIn || active.state.phase === 'failed') return 'unavailable';
      let revision = active.revision;
      const probe = (set: boolean) => {
        if (!current() || !this.musicReady(active) || revision !== active.revision) return Promise.resolve<VkHistoryProbe>('missing');
        return bounded(contents.executeJavaScriptInIsolatedWorld(world,
          [{ code: inspectVkHistoryFeedback(id, action, set, contents.getURL(), deadline, token) }], set)) as Promise<VkHistoryProbe>;
      };
      let state = await probe(false);
      if (!current() || active.revision !== revision) return current() ? 'cancelled' : aborted();
      if (state === 'missing') {
        const target = withVkDomain('https://vk.ru/audio' + id, this.settings.vkDomain);
        if (!target) return 'unavailable';
        if (target !== contents.getURL()) {
          // Await this specific navigation so loaded state from the old player
          // can never satisfy the requested recording.
          await bounded(contents.loadURL(target));
          if (!current()) return aborted();
        }
        while (current() && (active.state.phase as VkSiteState['phase']) === 'loading') await wait(100);
        if (!current()) return aborted();
        if (!this.musicReady(active)) return 'unavailable';
        revision = active.revision;
      }

      // Only observations are retried while awaiting the rendered controls.
      const preparation = Math.min(deadline, Date.now() + 3_000);
      while (current() && active.revision === revision) {
        state = await probe(false);
        if (!current() || active.revision !== revision) return current() ? 'cancelled' : aborted();
        if (state === 'on') return 'confirmed';
        if (state === 'off') break;
        if (Date.now() >= preparation) return 'unavailable';
        await wait(125);
      }
      if (!current() || active.revision !== revision) return aborted();
      // The isolated turn rechecks the ID and state before clicking. No retry
      // is allowed after this dispatch, even if the response is delayed/lost.
      dispatched = true;
      state = await probe(true);
      if (!current() || active.revision !== revision) return 'not-confirmed';
      if (state === 'on') return 'confirmed';
      if (state !== 'sent') return 'unavailable';
      const verification = Math.min(deadline, Date.now() + 2_500);
      do {
        await wait(150);
        if (!current() || active.revision !== revision) return 'not-confirmed';
        state = await probe(false);
        if (!current() || active.revision !== revision) return 'not-confirmed';
        if (state === 'on') return 'confirmed';
      } while (Date.now() < verification);
      return 'not-confirmed';
    } catch { return aborted(); }
    finally {
      if (active.historyOperation === operation) {
        active.historyOperation = undefined;
        if (this.active === active) this.visibility(active);
      }
    }
  }

  /**
   * Starts one of VK's own catalogue entries in the loaded music page. Unlike the
   * transport commands this is allowed while the page is not on screen: the point
   * of the control is to play VK music from Luma's own screens.
   */
  async collection(owner: BrowserWindow, id: unknown, kind: unknown, name?: unknown) {
    const active = this.active, contents = active?.view.webContents;
    const action = readVkCollection(kind);
    if (!action || !active || active.owner !== owner || active.id !== id || this.resetting || !contents || contents.isDestroyed()) return false;
    const literal = action === 'genre' || action === 'mood' ? readVkCollectionName(name) : undefined;
    if ((action === 'genre' || action === 'mood') && !literal) return false;
    if (!active.windowVisible || active.minimized) return false;
    active.historyOperation?.abort();
    // A background start keeps Luma's own screen in front, so the guest was opened
    // without bounds. Its catalogue only lays out inside a real viewport, so give it
    // the window's size while it stays invisible.
    if (!active.slot) {
      const [w, h] = active.owner.getContentSize();
      active.view.setBounds({ x: 0, y: 0, width: Math.max(1024, w), height: Math.max(720, h) });
      active.view.setVisible(false);
    }
    // Any page of the guest can be the one on screen; the catalogue only exists on
    // the music page, so the guest is sent there and given time to load it.
    if (!this.musicReady(active)) {
      this.navigate(active, vkMusicUrlFor(this.settings.vkDomain));
      const deadline = Date.now() + 12_000;
      while (!this.musicReady(active) && this.active === active && !contents.isDestroyed() && Date.now() < deadline) {
        await new Promise((resolve) => { setTimeout(resolve, 250); });
      }
      if (!this.musicReady(active)) return false;
    }
    const revision = active.revision;
    const wasForeground = active.foreground;
    try {
      const result: unknown = await contents.executeJavaScriptInIsolatedWorld(world, [{ code: inspectVkCollection(action, literal) }], true);
      const point = result && typeof result === 'object' ? (result as { point?: { x?: unknown; y?: unknown } }).point : undefined;
      const x = Math.round(Number(point?.x)), y = Math.round(Number(point?.y));
      if (!Number.isFinite(x) || !Number.isFinite(y) || x <= 0 || y <= 0) return false;
      if (active.revision !== revision || contents.isDestroyed()) return false;
      // The press has to be read back: only a reported playing track may keep the
      // guest alive after Luma's window stops laying it out.
      active.foreground = true;
      contents.sendInputEvent({ type: 'mouseMove', x, y });
      contents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      contents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
      for (let attempt = 0; attempt < 10 && !active.state.engaged; attempt++) {
        await new Promise((resolve) => { setTimeout(resolve, 500); });
        if (this.active !== active || active.revision !== revision) return false;
        active.foreground = true;
        await this.readTrack(active);
      }
      const started = active.state.engaged === true;
      if (!started) { active.foreground = wasForeground; this.visibility(active); }
      return started;
    } catch { return false; }
  }

  /**
   * Starts a saved VK listen on its own page without taking Luma's screen away. The
   * guest is given a viewport but stays invisible, and VK's transport is pressed with
   * a replayed input event, exactly like a catalogue card is.
   */
  async playTrack(owner: BrowserWindow, id: unknown, url: unknown) {
    const active = this.active, contents = active?.view.webContents;
    if (!active || active.owner !== owner || active.id !== id || this.resetting || !contents || contents.isDestroyed()) return false;
    if (!active.windowVisible || active.minimized || !vkSiteEntry(url)) return false;
    const expected = vkHistoryLink(url);
    if (!expected) return false;
    const matches = (track?: VkNowPlaying) => track?.playing === true && vkHistoryLink(track.link) === expected;
    active.historyOperation?.abort();
    const operation = new AbortController();
    active.historyOperation = operation;
    const live = () => this.active === active && active.historyOperation === operation
      && !operation.signal.aborted && !contents.isDestroyed() && !this.resetting
      && active.windowVisible && !active.minimized;
    const onPage = vkHistoryLink(contents.getURL()) === expected;
    const wasForeground = active.foreground;
    let started = false;
    if (!active.slot) {
      const [w, h] = active.owner.getContentSize();
      active.view.setBounds({ x: 0, y: 0, width: Math.max(1024, w), height: Math.max(720, h) });
      active.view.setVisible(false);
    }
    active.foreground = true;
    try {
      const needsNavigation = !onPage || !this.musicPageReady(active);
      const beforeNavigation = active.revision;
      if (needsNavigation) this.navigate(active, url);
      const targetReady = () => (!needsNavigation || active.revision !== beforeNavigation) && this.musicPageReady(active);
      const navigationDeadline = Date.now() + 15_000;
      while (live() && !targetReady() && active.state.phase !== 'failed' && Date.now() < navigationDeadline) {
        await delay(250, undefined, { signal: operation.signal });
      }
      if (!live() || !targetReady()) return false;
      const revision = active.revision, page = contents.getURL();
      const samePage = () => live() && revision === active.revision && page === contents.getURL();
      const observe = () => this.readTrack(active);
      const deadline = Date.now() + 7_000;
      let sent = false;
      while (samePage() && Date.now() < deadline) {
        await observe();
        if (!samePage()) return false;
        if (matches(active.state.track)) { started = true; return true; }
        if (!sent) {
          const invoke = (gesture: 'trusted' | 'click') => contents.executeJavaScriptInIsolatedWorld(world, [
            { code: inspectVkPlayer('toggle', undefined, gesture, expected) },
          ], true).catch(() => undefined);
          const result: unknown = await invoke('trusted');
          if (!samePage()) return false;
          // Geometry first, then a scripted click only when no native press can
          // reach the exact target in this document.
          if (result === false) sent = await invoke('click') === true;
          if (!samePage()) return false;
          if (!sent && result && typeof result === 'object' && 'point' in result) {
            const point = result.point as { x?: number; y?: number } | undefined;
            const x = point?.x, y = point?.y;
            if (typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y) && x > 0 && y > 0) {
              contents.sendInputEvent({ type: 'mouseMove', x, y });
              contents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
              contents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
              sent = true;
            }
          }
        }
        await delay(300, undefined, { signal: operation.signal });
      }
      return false;
    } catch { return false; }
    finally {
      if (this.active === active && active.historyOperation === operation) {
        active.historyOperation = undefined;
        if (!started) active.foreground = wasForeground;
        this.visibility(active);
      }
    }
  }

  /** Opens the album of the track that is open in the guest, with a real press. */
  async album(owner: BrowserWindow, id: unknown) {
    const active = this.active, contents = active?.view.webContents;
    if (!active || active.owner !== owner || active.id !== id || this.resetting || !contents || contents.isDestroyed()) return false;
    if (!active.windowVisible || active.minimized || !this.musicReady(active)) return false;
    active.historyOperation?.abort();
    const revision = active.revision;
    try {
      const result: unknown = await contents.executeJavaScriptInIsolatedWorld(world, [{ code: inspectVkAlbum() }], true);
      const point = result && typeof result === 'object' ? (result as { point?: { x?: unknown; y?: unknown } }).point : undefined;
      const x = Math.round(Number(point?.x)), y = Math.round(Number(point?.y));
      if (!Number.isFinite(x) || !Number.isFinite(y) || x <= 0 || y <= 0) return false;
      if (this.active !== active || active.revision !== revision || contents.isDestroyed()) return false;
      contents.sendInputEvent({ type: 'mouseMove', x, y });
      contents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      contents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
      return true;
    } catch { return false; }
  }

  private readonly commandGates = new WeakMap<VkView, ProviderCommandGate>();

  private commandGate(active: VkView) {
    let gate = this.commandGates.get(active);
    if (!gate) { gate = new ProviderCommandGate(); this.commandGates.set(active, gate); }
    return gate;
  }

  cancelCommand(owner: BrowserWindow, id: unknown, requestId: unknown) {
    const active = this.active;
    if (active?.owner === owner && active.id === id) this.commandGate(active).cancel(requestId);
  }

  async commandTracked(owner: BrowserWindow, id: unknown, action: unknown, fraction: unknown, raw: unknown): Promise<ProviderCommandResult> {
    const request = readProviderCommandRequest(raw);
    if (!request) return 'cancelled';
    if (action === 'back' || action === 'music' || action === 'reload') return 'rejected';
    return this.runCommand(owner, id, action, fraction, request);
  }

  async command(owner: BrowserWindow, id: unknown, action: unknown, fraction?: unknown) {
    return await this.runCommand(owner, id, action, fraction, { id: randomUUID(), expiresAt: Date.now() + 4000 }) === 'applied';
  }

  private async runCommand(owner: BrowserWindow, id: unknown, action: unknown, fraction: unknown, request: ProviderCommandRequest): Promise<ProviderCommandResult> {
    const active = this.active, contents = active?.view.webContents;
    if (this.resetting || !active || active.owner !== owner || active.id !== id || !contents || contents.isDestroyed()) return 'rejected';
    active.historyOperation?.abort();
    const foreground = this.inForeground(active) && !!active.slot;
    if (action === 'back' && foreground && contents.navigationHistory.canGoBack()) { contents.navigationHistory.goBack(); return 'applied'; }
    if (action === 'music' && foreground && !active.state.signIn) { this.navigate(active, vkMusicUrlFor(this.settings.vkDomain)); return 'applied'; }
    if (action === 'reload' && foreground) {
      if (vkSiteUrl(contents.getURL())) contents.reload();
      else this.navigate(active, active.entry);
      return 'applied';
    }
    const canControl = () => this.musicReady(active) && ((this.inForeground(active) && !!active.slot) || active.state.engaged === true);
    if (!canControl() || typeof action !== 'string') return 'rejected';
    const revision = active.revision, url = contents.getURL();
    const lease = this.commandGate(active).begin(commandLane(action), request,
      () => canControl() && active.revision === revision && contents.getURL() === url);
    const bounded = <T>(work: Promise<T>, ms = 750) => Promise.race([work.catch(() => undefined), delay(ms).then(() => undefined)]);
    try {
      const time = await bounded(contents.executeJavaScript('performance.timeOrigin'));
      if (!lease.live()) return 'cancelled';
      if (typeof time !== 'number' || !Number.isFinite(time)) return 'unconfirmed';
      const guarded = (code: string) => commandScript(code, url, time, request.expiresAt);
      const dom = (code: string): Promise<any> => contents.executeJavaScriptInIsolatedWorld(world, [{ code: guarded(code) }], true);
      const media = (code: string): Promise<any> => contents.executeJavaScript(guarded(code), true);
      const read = async () => {
        if (!lease.live()) return;
        const [visible, element] = await Promise.all([bounded(dom(inspectVkPlayer())), bounded(media(playback()))]);
        const track = readVkNowPlaying(visible);
        if (!track) return;
        return { ...track,
          playing: typeof element?.playing === 'boolean' ? element.playing : track.playing,
          timeline: element?.timeline?.seek || !track.timeline ? element?.timeline : track.timeline,
          observedTimeline: element?.timeline,
          volume: typeof element?.volume === 'number' ? element.volume : track.volume,
          muted: typeof element?.muted === 'boolean' ? element.muted : undefined,
        };
      };
      const before = await read();
      if (!lease.live()) return 'cancelled';
      if (!before) return 'unconfirmed';
      const ratio = vkSeekRatio(fraction);
      const field = action === 'like' ? 'liked' : action === 'dislike' ? 'disliked' : action;
      const isMode = field === 'liked' || field === 'disliked' || field === 'favorite' || field === 'shuffle' || field === 'repeat';
      const queueMode = action === 'shuffle' || action === 'repeat';
      if (action === 'pause' && !before.playing) return 'applied';
      if ((action === 'seek' && (ratio === undefined || !before.timeline?.seek)) ||
        (action === 'volume' && (ratio === undefined || before.volume === undefined)) ||
        (action === 'mute' && before.muted === undefined) ||
        (isMode && before[field] === undefined)) return 'unconfirmed';
      const sameTrack = (after: VkNowPlaying) => before.link && after.link
        ? before.link === after.link : before.title === after.title && before.artist === after.artist;
      const fromDom = async (control: VkPlaybackAction | 'seek', gesture: 'pointer' | 'trusted' = 'pointer') => {
        if (!lease.live()) return undefined;
        const code = inspectVkPlayer(control, ratio, gesture);
        const guardTrack = isMode || action === 'seek';
        const script = guardTrack
          ? `(() => { const track = ${inspectVkPlayer()}; if (!track || (track.link && ${JSON.stringify(before.link ?? '')} ? track.link !== ${JSON.stringify(before.link ?? '')} : track.title !== ${JSON.stringify(before.title)} || track.artist !== ${JSON.stringify(before.artist)})) return false; if (${queueMode} && track[${JSON.stringify(field)}] !== ${JSON.stringify(queueMode ? before[action] : undefined)}) return false; return ${code}; })()`
          : code;
        const result = await bounded(dom(script));
        if (!lease.live()) return undefined;
        if (result === undefined) return undefined;
        if (result === true || gesture !== 'trusted') return result === true;
        const x = Math.round(Number(result?.point?.x)), y = Math.round(Number(result?.point?.y));
        if (!Number.isFinite(x) || !Number.isFinite(y) || x <= 0 || y <= 0) return result === undefined ? undefined : false;
        contents.sendInputEvent({ type: 'mouseMove', x, y });
        contents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
        contents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
        return true;
      };
      const fromMedia = (control: VkPlaybackAction | 'seek') => lease.live() ? bounded(media(playback(control, ratio))) : Promise.resolve(undefined);
      let sent: unknown;
      if (action === 'seek' || action === 'volume' || action === 'mute') {
        sent = await fromMedia(action);
        if (sent === false && action === 'seek') sent = await fromDom(action, 'trusted');
        if (sent === false) sent = await fromDom(action);
      } else if (isMode) {
        // A retained guest still has a viewport and may need a native click.
        // Fall back only if no hit can be delivered, not on a read-back timeout.
        sent = await fromDom(action as VkPlaybackAction, 'trusted');
        if (queueMode && sent === false) sent = await fromDom(action as VkPlaybackAction, 'pointer');
      } else if (action === 'pause' || VK_TRANSPORT.some((value) => value === action)) {
        const control = action as VkPlaybackAction;
        sent = await fromMedia(control);
        if (sent === false) sent = await fromDom(control);
        if (sent === false && lease.live() && (control === 'toggle' || control === 'pause')) {
          // A detached audio element has neither a handler nor a visible button.
          // Try it only after both routes explicitly reported that nothing was sent.
          sent = await bounded(media(playback(control, undefined, true)));
        }
      } else return 'rejected';
      if (!lease.live()) return 'cancelled';
      if (sent !== true) return sent === false ? 'rejected' : 'unconfirmed';
      for (const wait of [160, 300, 540, 800]) {
        await delay(wait);
        if (!lease.live()) return 'cancelled';
        const after = await read();
        if (!lease.live()) return 'cancelled';
        if (!after) continue;
        if (action === 'pause' && !after.playing) return 'applied';
        if (action === 'toggle' && after.playing !== before.playing) return 'applied';
        if ((action === 'next' || action === 'previous') && !sameTrack(after)) return 'applied';
        if (action === 'seek' && ratio !== undefined && before.timeline && after.observedTimeline && sameTrack(after)
          && Math.abs(after.observedTimeline.position - ratio * before.timeline.duration) <= 2) return 'applied';
        if (action === 'volume' && ratio !== undefined && after.volume !== undefined && Math.abs(after.volume - ratio) <= .02) return 'applied';
        if (action === 'mute' && after.muted !== undefined && after.muted !== before.muted) return 'applied';
        if (isMode && sameTrack(after) && before[field] !== undefined && after[field] !== undefined && after[field] !== before[field]) return 'applied';
      }
      if (action === 'repeat' || action === 'shuffle') {
        const { title, artist, link } = before;
        const old = active.uncertain;
        const same = old && old.title === title && old.artist === artist && old.link === link;
        active.uncertain = { ...(same ? old : {}), title, artist, link, [action]: before[action] };
      }
      return 'unconfirmed';
    } catch { return lease.live() ? 'unconfirmed' : 'cancelled'; }
    finally { lease.done(); void this.readTrack(active); }
  }

  async clear(owner: BrowserWindow, id: unknown, message: Electron.MessageBoxOptions) {
    const active = this.active;
    if (this.resetting || !active || active.owner !== owner || active.id !== id) return false;
    this.resetting = active.confirming = true;
    this.visibility(active);
    try {
      if ((await dialog.showMessageBox(owner, message)).response !== 1 || this.active !== active) return false;
      // Destroy the guest before clearing storage so it cannot write old sign-in data back.
      // The React pane reopens the official sign-in page after the request completes.
      this.publish(active, { phase: 'loading', host: '', back: false, signIn: false, track: undefined, engaged: undefined, cover: undefined });
      this.dispose(active, false);
      for (const isolated of [this.partition(), session.fromPartition(LEGACY_VK_SESSION)]) {
        await isolated.closeAllConnections();
        await isolated.clearStorageData();
        await isolated.clearAuthCache();
        await isolated.clearCache();
        isolated.flushStorageData();
      }
      return true;
    } finally {
      this.resetting = false;
      if (this.active === active) { active.confirming = false; this.visibility(active); }
    }
  }
}


import { session, WebContentsView } from 'electron';
import type { BrowserWindow, Session } from 'electron';
import { randomUUID } from 'node:crypto';
import { WEB_SITE_CONFIG, readWebAction, readWebBounds, readWebSite, webCoverUrl, webSiteHome, webSiteUrl } from '../src/shared/web-site.js';
import type { WebSiteId, WebSiteState } from '../src/shared/web-site.js';
import { webCosmeticScript } from './web-appearance.js';
import { readWebProbe, webInspectScript, webSeekScript } from './web-player.js';
import type { WebControls, WebProbeResult } from './web-player.js';

interface Guest {
  id: number;
  site: WebSiteId;
  owner: BrowserWindow;
  view: WebContentsView;
  state: WebSiteState;
  poll?: ReturnType<typeof setInterval>;
  shown: boolean;
  /** Current cover: one per mirrored track, so a stale fetch can be dropped. */
  cover?: { key: string; id: string; image?: WebCover };
  reading: boolean;
  /** Where the site's own transport was last seen, so a command can press it. */
  controls?: WebControls;
}

const MAX_COVER_BYTES = 3_000_000;
export interface WebCover { mime: string; bytes: Uint8Array<ArrayBuffer> }
const covers = new Map<string, WebCover>();

/**
 * Yandex Music and the Spotify web player as Luma's own players: each service gets a
 * persistent isolated profile, the guest is never disposed while it loads, and only the
 * state the page reports is mirrored back into Luma.
 */
export class WebSites {
  private readonly guests = new Map<number, Guest>();
  private readonly sessions = new Map<WebSiteId, Session>();

  artwork(id: string) {
    return covers.get(id);
  }

  private partition(site: WebSiteId) {
    const config = WEB_SITE_CONFIG[site];
    let isolated = this.sessions.get(site);
    if (!isolated) {
      isolated = session.fromPartition(config.partition, { cache: true });
      isolated.setPermissionRequestHandler((_contents, permission, callback) => {
        callback(permission === 'media' || permission === 'fullscreen' || permission === 'clipboard-sanitized-write');
      });
      isolated.setPermissionCheckHandler((_contents, permission) => permission === 'media' || permission === 'fullscreen');
      this.sessions.set(site, isolated);
    }
    return isolated;
  }

  /** Only the guest itself can be closed from the renderer, never another service's page. */
  private find(owner: BrowserWindow, id: unknown) {
    const guest = typeof id === 'number' ? this.guests.get(id) : undefined;
    return guest && guest.owner === owner ? guest : undefined;
  }

  private publish(guest: Guest, patch: Partial<WebSiteState> = {}) {
    guest.state = { ...guest.state, ...patch };
    if (guest.owner.isDestroyed()) return;
    guest.owner.webContents.send('web-site:state', guest.id, guest.state);
  }

  open(owner: BrowserWindow, id: unknown, siteValue: unknown, url: unknown, bounds: unknown) {
    const site = readWebSite(siteValue);
    if (!site || typeof id !== 'number') return false;
    this.close(owner);
    const view = new WebContentsView({
      webPreferences: {
        partition: WEB_SITE_CONFIG[site].partition,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    });
    const guest: Guest = {
      id, site, owner, view, shown: false, reading: false,
      state: { host: '', phase: 'loading', back: false, signIn: false },
    };
    this.guests.set(id, guest);
    this.partition(site);
    const contents = view.webContents;
    contents.setAudioMuted(false);
    const publish = () => this.publishSite(guest);
    // Spotify and Yandex open album and playlist pages in a popup window; Luma keeps
    // every press inside the same guest so the music plays where the tab is.
    contents.setWindowOpenHandler(({ url }) => {
      const same = WEB_SITE_CONFIG[site].hosts.some((host) => url.startsWith(`https://${host}`));
      if (same) void contents.loadURL(url).catch(() => {});
      return { action: 'deny' };
    });
    contents.on('dom-ready', () => {
      this.applyCosmetics(guest);
      this.publish(guest, { phase: 'ready' });
      void this.read(guest);
    });
    contents.on('did-navigate', () => this.applyCosmetics(guest));
    contents.on('did-navigate-in-page', () => this.applyCosmetics(guest));
    contents.on('did-fail-load', (_event, code, description, address, isMainFrame) => {
      if (!isMainFrame || code === -3 /* aborted */) return;
      this.publish(guest, { phase: 'failed' });
      void description;
      void address;
    });
    contents.on('did-navigate', publish);
    contents.on('did-navigate-in-page', publish);
    contents.on('did-finish-load', () => this.applyCosmetics(guest));
    contents.on('will-navigate', (event, target) => {
      if (!WEB_SITE_CONFIG[site].hosts.some((host) => target.startsWith(`https://${host}/`) || target === `https://${host}`)) event.preventDefault();
    });
    const box = readWebBounds(bounds, owner.webContents.getZoomFactor());
    view.setBounds(box ?? { x: 0, y: 0, width: 0, height: 0 });
    view.setVisible(false);
    const start = typeof url === 'string' ? url : '';
    const safe = WEB_SITE_CONFIG[site].hosts.some((host) => start.startsWith(`https://${host}`)) ? start : webSiteHome(site);
    void contents.loadURL(safe).catch(() => this.publish(guest, { phase: 'failed' }));
    guest.poll = setInterval(() => void this.read(guest), 1_200);
    return true;
  }

  private applyCosmetics(guest: Guest) {
    const contents = guest.view.webContents;
    if (contents.isDestroyed()) return;
    const code = webCosmeticScript(guest.site);
    void contents.executeJavaScript(code, true).catch(() => {});
  }

  private publishSite(guest: Guest) {
    if (guest.view.webContents.isDestroyed()) return;
    const url = guest.view.webContents.getURL();
    let host = '';
    try { host = new URL(url).host; } catch { /* about:blank and failed loads */ }
    this.publish(guest, {
      host,
      back: guest.view.webContents.navigationHistory.canGoBack(),
      signIn: WEB_SITE_CONFIG[guest.site].auth.includes(host),
    });
  }

  layout(owner: BrowserWindow, id: unknown, bounds: unknown, foreground?: unknown) {
    const guest = this.find(owner, id);
    if (!guest || guest.view.webContents.isDestroyed()) return false;
    const box = readWebBounds(bounds, guest.owner.webContents.getZoomFactor());
    if (!box) {
      guest.shown = false;
      guest.view.setVisible(false);
      // Leaving the pane is not a pause: the service keeps its sound until the user stops it.
      guest.view.webContents.setAudioMuted(false);
      // Detach as well: a hidden sibling view must never sit above another guest.
      try { guest.owner.contentView.removeChildView(guest.view); } catch { /* not attached */ }
      return true;
    }
    guest.view.setBounds(box);
    // Re-adding an attached child raises it, so the visible guest is always on top.
    guest.owner.contentView.addChildView(guest.view);
    guest.view.setVisible(true);
    guest.view.webContents.setAudioMuted(false);
    void foreground;
    if (!guest.shown) {
      guest.shown = true;
      void this.read(guest);
    }
    return true;
  }

  close(owner?: BrowserWindow, id?: unknown) {
    for (const guest of [...this.guests.values()]) {
      if (owner && guest.owner !== owner) continue;
      if (id !== undefined && guest.id !== id) continue;
      this.dispose(guest);
    }
    return true;
  }

  private dispose(guest: Guest) {
    this.guests.delete(guest.id);
    if (guest.poll) clearInterval(guest.poll);
    guest.cover = undefined;
    try {
      guest.owner.contentView.removeChildView(guest.view);
    } catch { /* the window may already be gone */ }
    if (!guest.view.webContents.isDestroyed()) guest.view.webContents.close();
    this.publish(guest, { phase: 'closed' });
  }

  async command(owner: BrowserWindow, id: unknown, action: unknown, ratio?: unknown) {
    const guest = this.find(owner, id);
    const command = readWebAction(action);
    if (!guest || !command || guest.view.webContents.isDestroyed()) return false;
    const contents = guest.view.webContents;
    if (command === 'back') {
      if (!contents.navigationHistory.canGoBack()) return false;
      contents.navigationHistory.goBack();
      return true;
    }
    if (command === 'reload') { contents.reload(); return true; }
    if (command === 'home') { void contents.loadURL(webSiteHome(guest.site)).catch(() => {}); return true; }
    if (command === 'login') { void contents.loadURL(WEB_SITE_CONFIG[guest.site].login).catch(() => {}); return true; }
    if (command === 'seek') {
      const fraction = typeof ratio === 'number' && Number.isFinite(ratio) ? ratio : undefined;
      if (fraction === undefined) return false;
      // The page's own progress bar is the target: a press in the middle of it is what a
      // listener would do, and it works even when the media comes from a blob stream.
      const seekable = guest.controls?.progress ?? (await this.controls(guest))?.progress;
      if (seekable) {
        const x = Math.round(seekable.left + seekable.width * Math.min(1, Math.max(0, fraction)));
        this.press(contents, x, seekable.y);
        await new Promise((resolve) => setTimeout(resolve, 250));
        void this.read(guest);
        return true;
      }
      const moved = await contents.executeJavaScript(webSeekScript(fraction), true).catch(() => false);
      void this.read(guest);
      return moved === true;
    }
    // The site's own button is pressed with a real input event, exactly like VK's transport.
    const target = guest.controls?.[command] ?? (await this.controls(guest))?.[command];
    if (target && 'x' in target) {
      this.press(contents, target.x, target.y);
      await new Promise((resolve) => setTimeout(resolve, 250));
      void this.read(guest);
      return true;
    }
    // A site that frames its transport elsewhere still answers its own media keys.
    const key = command === 'toggle' ? 'MediaPlayPause' : command === 'next' ? 'MediaNextTrack' : 'MediaPreviousTrack';
    contents.sendInputEvent({ type: 'keyDown', keyCode: key });
    contents.sendInputEvent({ type: 'keyUp', keyCode: key });
    await new Promise((resolve) => setTimeout(resolve, 350));
    void this.read(guest);
    return true;
  }

  private press(contents: Electron.WebContents, x: number, y: number) {
    contents.sendInputEvent({ type: 'mouseMove', x, y });
    contents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    contents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
  }

  /** Re-inspects the page when a command arrives before the next poll. */
  private async controls(guest: Guest) {
    const contents = guest.view.webContents;
    if (contents.isDestroyed()) return undefined;
    const raw = await contents.executeJavaScript(webInspectScript(guest.site), true).catch(() => undefined);
    const result = readWebProbe(raw);
    if (!result) return undefined;
    guest.controls = result.controls;
    return result.controls;
  }

  /** A clean profile: the site forgets the account and Luma drops every mirrored cover. */
  async reset(owner: BrowserWindow, id: unknown) {
    const guest = this.find(owner, id);
    if (!guest) return false;
    const site = guest.site;
    this.dispose(guest);
    covers.clear();
    await this.partition(site).clearStorageData().catch(() => {});
    return true;
  }

  private async read(guest: Guest) {
    const contents = guest.view.webContents;
    // A guest that is playing keeps reporting while its pane is away: the dock on the
    // home screen mirrors the service, so it must not freeze the moment the tab closes.
    const playing = guest.state.track?.playing === true;
    if (guest.reading || contents.isDestroyed() || (!guest.shown && !playing)) return;
    guest.reading = true;
    try {
      const raw = await contents.executeJavaScript(webInspectScript(guest.site), true).catch(() => undefined);
      const result = readWebProbe(raw);
      if (this.guests.get(guest.id) !== guest) return;
      if (!result) { this.publishSite(guest); return; }
      const link = webSiteUrl(guest.site, result.href);
      const track = result.title ? {
        title: result.title,
        artist: result.artist,
        playing: result.playing,
        ...(link ? { link } : {}),
        ...(result.position === undefined ? {} : { position: Math.round(result.position * 10) / 10 }),
        ...(result.duration ? { duration: Math.round(result.duration * 10) / 10 } : {}),
      } : undefined;
      guest.controls = result.controls;
      this.publishSite(guest);
      this.publish(guest, { track });
      await this.syncCover(guest, result);
    } finally {
      guest.reading = false;
    }
  }

  /** Mirrors the page's artwork through Luma's own protocol, one image per track. */
  private async syncCover(guest: Guest, result: WebProbeResult) {
    const allowed = WEB_SITE_CONFIG[guest.site].artwork;
    const urls = result.artwork.filter((value) => {
      try { return allowed.includes(new URL(value).hostname); } catch { return false; }
    });
    if (!urls.length) {
      if (guest.cover) { guest.cover = undefined; this.publish(guest, { cover: undefined }); }
      return;
    }
    const key = JSON.stringify([result.title, result.artist, urls]);
    if (guest.cover?.key === key) {
      if (guest.cover.image) this.publish(guest, { cover: webCoverUrl(guest.cover.id) });
      return;
    }
    const cover: NonNullable<Guest['cover']> = { key, id: randomUUID() };
    guest.cover = cover;
    this.publish(guest, { cover: undefined });
    for (const url of urls) {
      const image = await this.fetchCover(guest.site, url);
      if (this.guests.get(guest.id) !== guest || guest.cover !== cover) return;
      if (!image) continue;
      covers.set(cover.id, image);
      cover.image = image;
      this.publish(guest, { cover: webCoverUrl(cover.id) });
      return;
    }
  }

  private async fetchCover(site: WebSiteId, url: string): Promise<WebCover | undefined> {
    try {
      const response = await this.partition(site).fetch(url, { signal: AbortSignal.timeout(6_000) });
      if (!response.ok) return;
      const mime = response.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
      if (!/^image\/(?:jpeg|png|webp|gif|avif)$/u.test(mime)) return;
      const bytes = new Uint8Array(await response.arrayBuffer()) as Uint8Array<ArrayBuffer>;
      if (!bytes.byteLength || bytes.byteLength > MAX_COVER_BYTES) return;
      return { mime, bytes };
    } catch {
      return;
    }
  }
}

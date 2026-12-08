import { session, WebContentsView } from 'electron';
import type { BrowserWindow, Session } from 'electron';
import { randomUUID } from 'node:crypto';
import { WEB_SITE_CONFIG, nextPlayerWarning, readWebAction, readWebBounds, readWebFailure, readWebSite, webCoverUrl, webSiteHome, webSiteUrl } from '../src/shared/web-site.js';
import type { PlayerWatch } from '../src/shared/web-site.js';
import type { WebBounds, WebNowPlaying, WebSiteId, WebSiteState, WebSiteAction } from '../src/shared/web-site.js';
import { webCosmeticScript, webParkScript } from './web-appearance.js';
import { readWebProbe, webActionScript, webInspectScript, webLevelScript, webSeekScript } from './web-player.js';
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
  /** Consecutive probes that found no player bar, so a redesign is reported once. */
  watch: PlayerWatch;
  /** Where the site's own transport was last seen, so a command can press it. */
  controls?: WebControls;
  /** A guest that is playing stays attached to the window even with its pane closed. */
  attached: boolean;
  /** The page has been told its pane is away and must keep playing. */
  parked: boolean;
  /** A failed pane is reloaded once by itself before it is ever reported as broken. */
  retried: boolean;
  /** The document that really finished loading; an attempted address is never enough. */
  loaded: string;
}

const MAX_COVER_BYTES = 3_000_000;
/** The track field behind each switch a service may render. */
const MARK: Record<string, 'liked' | 'disliked' | 'favorite' | 'shuffle' | 'repeat'> = {
  like: 'liked', dislike: 'disliked', favorite: 'favorite', shuffle: 'shuffle', repeat: 'repeat',
};
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Only the service's own https page counts as loaded; a Chromium error page does not. */
const isServicePage = (url: string) => /^https:\/\//u.test(url);

/**
 * Services repeat the artist inside their own title («Артист — Трек», or the artist as the
 * whole title). The card shows the pair once, so a track never looks broken on the stage.
 */
function splitCredit(title: string, artist: string) {
  const value = title.replace(/\s+/gu, ' ').trim();
  if (!artist || !value) return { title: value, artist };
  const quoted = artist.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const prefixed = new RegExp(`^${quoted}\\s*[—–\\-·:]\\s*(.+)$`, 'iu').exec(value);
  if (prefixed) return { title: prefixed[1].trim(), artist };
  return { title: value === artist ? value : value, artist };
}
export interface WebCover { mime: string; bytes: Uint8Array<ArrayBuffer> }
const covers = new Map<string, WebCover>();

/**
 * Yandex Music and the Spotify web player as Luma's own players: each service gets a
 * persistent isolated profile, the guest is never disposed while it loads, and only the
 * state the page reports is mirrored back into Luma.
 */
export class WebSites {
  private readonly guests = new Map<number, Guest>();
  /** One live guest per service and window, so a tab switch never restarts a player. */
  private readonly bySite = new Map<string, Guest>();
  private readonly sessions = new Map<WebSiteId, Session>();

  artwork(id: string) {
    return covers.get(id);
  }

  private partition(site: WebSiteId) {
    const config = WEB_SITE_CONFIG[site];
    let isolated = this.sessions.get(site);
    if (!isolated) {
      isolated = session.fromPartition(config.partition, { cache: true });
      // A service page is third-party content: it may go fullscreen and copy a link, but it
      // never gets the microphone or the camera. Playback needs no capture permission, so
      // granting `media` here would only allow a page to record without the user asking.
      isolated.setPermissionRequestHandler((_contents, permission, callback) => {
        callback(permission === 'fullscreen' || permission === 'clipboard-sanitized-write');
      });
      isolated.setPermissionCheckHandler((_contents, permission) => permission === 'fullscreen');
      isolated.setDevicePermissionHandler(() => false);
      isolated.setDisplayMediaRequestHandler((_request, callback) => callback({}));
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
    // Coming back to a service Luma already opened is not a reload: the same guest is
    // brought forward, so a track that kept playing is still at its own position.
    const parked = this.bySite.get(`${owner.id}:${site}`);
    if (parked && !parked.view.webContents.isDestroyed()) {
      this.reuse(parked, id, bounds);
      return true;
    }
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
      id, site, owner, view, shown: false, reading: false, attached: false, parked: false, retried: false, loaded: '',
      watch: { silent: 0 },
      state: { host: '', phase: 'loading', back: false, signIn: false },
    };
    this.guests.set(id, guest);
    this.bySite.set(`${owner.id}:${site}`, guest);
    // Opening one service silences the other: only one site may own the sound.
    this.pauseOthers(owner, guest);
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
    contents.on('did-start-loading', () => { guest.loaded = ''; });
    contents.on('dom-ready', () => {
      guest.loaded = contents.getURL();
      this.applyCosmetics(guest);
      // A page that reloaded while its pane was closed is told again where it lives.
      if (guest.parked && !contents.isDestroyed()) void contents.executeJavaScript(webParkScript(true), true).catch(() => {});
      guest.retried = false;
      this.publish(guest, { phase: 'ready', error: undefined });
      void this.read(guest);
    });
    // The pane's phase follows the page that is really there: a stop of loading on an
    // https document means the site is up, whatever an earlier event said.
    // A fresh document has not had a chance to render the player yet: the silence counter
    // starts over and a warning left from the previous page is cleared with it.
    contents.on('did-stop-loading', () => {
      guest.watch = nextPlayerWarning(guest.watch, 'reload', Date.now()).watch;
      if (guest.state.warn) this.publish(guest, { warn: undefined });
      this.syncPhase(guest);
    });
    contents.on('did-navigate', () => this.applyCosmetics(guest));
    contents.on('did-navigate-in-page', () => this.applyCosmetics(guest));
    contents.on('did-fail-load', (_event, code, description, address, isMainFrame) => {
      // -3 is an aborted navigation: the page moved on by itself while starting, which is
      // how both Яндекс Музыка and Spotify begin. It is not a failed pane.
      if (!isMainFrame || code === -3 || code === 0 || contents.isDestroyed()) return;
      const current = contents.getURL();
      // A superseded navigation, or one that already landed on the service's own page.
      if (/^https:\/\//u.test(current) && current !== address) return this.syncPhase(guest);
      this.publish(guest, { phase: 'failed', error: readWebFailure(code, description) });
    });
    contents.on('did-navigate', publish);
    contents.on('did-navigate-in-page', publish);
    contents.on('did-finish-load', () => { guest.loaded = contents.getURL(); this.applyCosmetics(guest); });
    contents.on('will-navigate', (event, target) => {
      if (!WEB_SITE_CONFIG[site].hosts.some((host) => target.startsWith(`https://${host}/`) || target === `https://${host}`)) event.preventDefault();
    });
    const box = readWebBounds(bounds, owner.webContents.getZoomFactor());
    view.setBounds(box ?? { x: 0, y: 0, width: 0, height: 0 });
    view.setVisible(false);
    const start = typeof url === 'string' ? url : '';
    const safe = WEB_SITE_CONFIG[site].hosts.some((host) => start.startsWith(`https://${host}`)) ? start : webSiteHome(site);
    // A service that redirects itself right after start rejects its first loadURL with
    // ERR_ABORTED. That is a normal start: report what the page really is, not the abort.
    void contents.loadURL(safe).catch((error: unknown) => {
      if (contents.isDestroyed()) return;
      const code = Number((error as { errno?: unknown } | undefined)?.errno);
      // An abort is a normal start (the page moved on by itself); anything else is only
      // forgiven when the document it landed on actually finished loading.
      if (code === -3) { this.syncPhase(guest); return; }
      this.syncPhase(guest);
      if (guest.state.phase === 'ready') return;
      const message = typeof (error as { message?: unknown } | undefined)?.message === 'string'
        ? (error as { message: string }).message : '';
      this.publish(guest, { phase: 'failed', error: readWebFailure(Number.isFinite(code) ? code : undefined, message) });
    });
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
    void foreground;
    if (!box) {
      guest.shown = false;
      // Leaving the pane is not a pause: the service keeps its sound until the user stops it.
      this.park(guest);
      return true;
    }
    this.mount(guest, box);
    if (!guest.shown) {
      guest.shown = true;
      // Showing a pane that reports a broken page gives it one quiet second chance.
      this.retry(guest);
      void this.read(guest);
    }
    this.syncPhase(guest);
    return true;
  }

  /**
   * The pane's phase is read from the guest itself, never from a stale event alone. A
   * document counts only after it reported itself: the address of an attempted load is
   * the same string whether the page arrived or not.
   */
  private syncPhase(guest: Guest) {
    const contents = guest.view.webContents;
    if (contents.isDestroyed() || contents.isLoading()) return;
    const url = contents.getURL();
    if (!isServicePage(url) || url !== guest.loaded) return;
    if (guest.state.phase !== 'ready' || guest.state.error) this.publish(guest, { phase: 'ready', error: undefined });
  }

  /** A page that failed while nobody was looking is reloaded once, without a notice. */
  private retry(guest: Guest) {
    const contents = guest.view.webContents;
    if (contents.isDestroyed() || guest.state.phase !== 'failed' || guest.retried) return;
    guest.retried = true;
    if (contents.getURL() === guest.loaded) { contents.reload(); return; }
    void contents.loadURL(webSiteHome(guest.site)).catch(() => {});
  }

  /** Puts the guest back on screen at its pane's box, above every other guest. */
  private mount(guest: Guest, box: WebBounds) {
    const owner = guest.owner;
    if (owner.isDestroyed() || guest.view.webContents.isDestroyed()) return;
    guest.view.setBounds(box);
    // Re-adding an attached child raises it, so the visible guest is always on top.
    try { owner.contentView.addChildView(guest.view); guest.attached = true; } catch { /* window gone */ }
    guest.view.setVisible(true);
    guest.view.webContents.setAudioMuted(false);
    void guest.view.webContents.executeJavaScript(webParkScript(false), true).catch(() => {});
    guest.parked = false;
  }

  /**
   * The pane is closed: the view stops painting, but a guest that owns the sound stays
   * attached to the window so the page keeps running exactly as it did.
   */
  private park(guest: Guest) {
    const contents = guest.view.webContents;
    if (contents.isDestroyed()) return;
    contents.setAudioMuted(false);
    guest.view.setVisible(false);
    guest.view.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    // The page is told it is still on screen, so a player that stops on a hidden tab
    // never notices that its pane was closed.
    if (!guest.parked) {
      guest.parked = true;
      void contents.executeJavaScript(webParkScript(true), true).catch(() => {});
    }
    if (guest.state.track?.playing === true) {
      if (!guest.attached && !guest.owner.isDestroyed()) {
        try { guest.owner.contentView.addChildView(guest.view); guest.attached = true; } catch { /* window gone */ }
      }
      return;
    }
    if (guest.attached) {
      try { guest.owner.contentView.removeChildView(guest.view); } catch { /* not attached */ }
      guest.attached = false;
    }
  }

  /** A parked guest is re-checked whenever it starts or stops playing on its own. */
  private settle(guest: Guest) {
    if (guest.shown || guest.view.webContents.isDestroyed()) return;
    const playing = guest.state.track?.playing === true;
    if (playing !== guest.attached) this.park(guest);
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
    const key = `${guest.owner.id}:${guest.site}`;
    if (this.bySite.get(key) === guest) this.bySite.delete(key);
    if (guest.poll) clearInterval(guest.poll);
    guest.cover = undefined;
    guest.attached = false;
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
    if (command === 'home') { this.load(guest, webSiteHome(guest.site)); return true; }
    if (command === 'login') { this.load(guest, WEB_SITE_CONFIG[guest.site].login); return true; }
    if (command === 'seek') {
      const fraction = typeof ratio === 'number' && Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : undefined;
      if (fraction === undefined) return false;
      // The page's own progress bar is the target: a press in the middle of it is what a
      // listener would do, and it works even when the media comes from a blob stream.
      const moved = await contents.executeJavaScript(webSeekScript(guest.site, fraction), true).catch(() => false);
      const seekable = guest.controls?.progress ?? (await this.controls(guest))?.progress;
      if (moved !== true && seekable) {
        this.press(contents, Math.round(seekable.left + seekable.width * fraction), seekable.y);
      }
      await delay(260);
      void this.read(guest);
      return moved === true || !!seekable;
    }
    if (command === 'volume' || command === 'mute') {
      const level = typeof ratio === 'number' && Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : undefined;
      if (command === 'volume' && level === undefined) return false;
      const changed = await contents.executeJavaScript(webLevelScript(guest.site, command, level), true).catch(() => false);
      await delay(160);
      void this.read(guest);
      return changed === true;
    }
    const switchField = MARK[command];
    const before = switchField ? this.mark(guest.state.track, switchField) : undefined;
    if (!await this.play(guest, command)) {
      // A site that frames its transport elsewhere still answers its own media keys.
      const key = command === 'toggle' ? 'MediaPlayPause' : command === 'next' ? 'MediaNextTrack' : command === 'previous' ? 'MediaPreviousTrack' : '';
      if (!key) return false;
      contents.sendInputEvent({ type: 'keyDown', keyCode: key });
      contents.sendInputEvent({ type: 'keyUp', keyCode: key });
      await delay(360);
      void this.read(guest);
      return true;
    }
    await delay(240);
    let result = await this.read(guest);
    if (!switchField || before === undefined) return true;
    // A mark that did not move may still be waiting for the service: give it a moment,
    // then press the very point Luma last saw, which is a genuine click on the button.
    for (const wait of [180, 320]) {
      await delay(wait);
      if (this.mark(result, switchField) !== before) return true;
      if (!guest.shown && !guest.attached) break;
      const control = command as keyof WebControls;
      const point = guest.controls?.[control] ?? (await this.controls(guest))?.[control];
      if (!point || !('x' in point)) break;
      this.press(contents, point.x, point.y);
      result = await this.read(guest);
    }
    return true;
  }

  /** Presses the site's own control, inside the page first so it works while parked. */
  private async play(guest: Guest, command: WebSiteAction) {
    const contents = guest.view.webContents;
    if (contents.isDestroyed()) return false;
    const clicked = await contents.executeJavaScript(webActionScript(guest.site, command), true).catch(() => false);
    if (clicked === true) return true;
    const control = command as keyof WebControls;
    const target = guest.controls?.[control] ?? (await this.controls(guest))?.[control];
    if (target && 'x' in target) {
      this.press(contents, target.x, target.y);
      return true;
    }
    return false;
  }

  /** Luma's own playback took over: every service guest goes quiet. */
  pause(owner: BrowserWindow) {
    for (const guest of [...this.guests.values()]) {
      if (guest.owner !== owner || guest.state.track?.playing !== true) continue;
      void this.play(guest, 'toggle');
    }
    return true;
  }

  /** Opens one service at a time: another site's sound never runs underneath. */
  private pauseOthers(owner: BrowserWindow, keep: Guest) {
    for (const other of [...this.guests.values()]) {
      if (other === keep || other.owner !== owner || other.state.track?.playing !== true) continue;
      void this.play(other, 'toggle');
    }
  }

  private load(guest: Guest, url: string) {
    const contents = guest.view.webContents;
    if (contents.isDestroyed()) return;
    const safe = WEB_SITE_CONFIG[guest.site].hosts.some((host) => url.startsWith(`https://${host}`)) ? url : webSiteHome(guest.site);
    void contents.loadURL(safe).catch(() => {});
  }

  private mark(track: WebNowPlaying | undefined, field: 'liked' | 'disliked' | 'favorite' | 'shuffle' | 'repeat') {
    if (!track) return undefined;
    const value = track[field];
    return typeof value === 'boolean' || typeof value === 'string' ? value : undefined;
  }

  /** Hands a service Luma already has alive to the renderer's fresh pane. */
  private reuse(guest: Guest, id: number, bounds: unknown) {
    if (guest.id !== id) {
      this.guests.delete(guest.id);
      guest.id = id;
      this.guests.set(id, guest);
    }
    this.pauseOthers(guest.owner, guest);
    // The new pane may have missed the states sent to the old one, and a state that says
    // «failed» is re-read from the page itself before it is ever shown again.
    this.syncPhase(guest);
    this.publish(guest, {});
    void this.read(guest);
    const box = readWebBounds(bounds, guest.owner.webContents.getZoomFactor());
    if (box) { this.mount(guest, box); guest.shown = true; }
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
    const result = await this.probe(guest);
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
      const result = await this.probe(guest);
      if (this.guests.get(guest.id) !== guest) return;
      if (!result) { this.publishSite(guest); return; }
      // A page that answers with no player bar for long enough is a service that changed its
      // layout or lost the session; say so once instead of retrying into the void.
      const watch = nextPlayerWarning(guest.watch, { found: Boolean(result.title || result.artist || result.controls.toggle) }, Date.now());
      guest.watch = watch.watch;
      if (watch.warn !== guest.state.warn) this.publish(guest, { warn: watch.warn });
      const link = webSiteUrl(guest.site, result.href);
      // The service's own marks travel with the track: Luma only offers a switch the site
      // renders for this very track, and its state is the state the site shows.
      const credit = splitCredit(result.title, result.artist);
      const track = credit.title ? {
        title: credit.title,
        artist: credit.artist,
        playing: result.playing,
        ...(link ? { link } : {}),
        ...(result.position === undefined ? {} : { position: Math.round(result.position * 10) / 10 }),
        ...(result.duration ? { duration: Math.round(result.duration * 10) / 10 } : {}),
        ...(result.liked === undefined ? {} : { liked: result.liked }),
        ...(result.disliked === undefined ? {} : { disliked: result.disliked }),
        ...(result.favorite === undefined ? {} : { favorite: result.favorite }),
        ...(result.shuffle === undefined ? {} : { shuffle: result.shuffle }),
        ...(result.repeat === undefined ? {} : { repeat: result.repeat }),
        ...(result.volume === undefined ? {} : { volume: Math.round(result.volume * 100) / 100 }),
        ...(result.muted === undefined ? {} : { muted: result.muted }),
      } : undefined;
      guest.controls = result.controls;
      this.publishSite(guest);
      this.publish(guest, { track });
      // A page that answers with a track is loaded, whatever an earlier event claimed.
      if (guest.state.phase !== 'ready') this.publish(guest, { phase: 'ready', error: undefined });
      this.settle(guest);
      await this.syncCover(guest, result);
      return result;
    } catch {
      // A page that answers nothing keeps its last known state instead of breaking the poll.
      return undefined;
    } finally {
      guest.reading = false;
    }
  }

  /**
   * Reads the page, but never waits on it forever: a probe that hangs would otherwise
   * keep `reading` set and stop every later poll, leaving Luma without a track.
   */
  private async probe(guest: Guest) {
    const contents = guest.view.webContents;
    if (contents.isDestroyed()) return undefined;
    const answer = contents.executeJavaScript(webInspectScript(guest.site), true).catch(() => undefined);
    const raw = await Promise.race([answer, delay(4_000).then(() => undefined)]);
    return readWebProbe(raw);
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

import { dialog, session, shell, WebContentsView } from 'electron';
import type { BrowserWindow, Session } from 'electron';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { clearWebSession, WebSessionResetMarkers } from './web-session.js';
import { WEB_SITE_CONFIG, nextPlayerWarning, readWebAction, readWebBounds, readWebFailure, readWebSite, rememberSpotifyWebRetry, spotifyAppHandoff, spotifyBrowserUrl, spotifyWebRetryUrl, webCoverUrl, webGuestUrl, webItemUrl, webPlayerUrl, webSiteHome, webSiteUrl, webTrackLink } from '../src/shared/web-site.js';
import type { PlayerWatch } from '../src/shared/web-site.js';
import type { WebBounds, WebSiteId, WebSiteState, WebSiteAction } from '../src/shared/web-site.js';
import { mountGuestSurface, parkGuestSurface } from './guest-surface.js';
import { webCosmeticScript, webParkScript } from './web-appearance.js';
import { readWebProbe, webActionScript, webInspectScript, webLevelScript, webSeekScript } from './web-player.js';
import type { WebControls, WebProbeResult } from './web-player.js';
import { WebCoverCache, readWebCover, webCoverTrackIdentity, webCoverCandidates } from './web-cover-cache.js';
import type { WebCover, WebCoverTrack } from './web-cover-cache.js';

import { readProviderCommandRequest } from '../src/shared/provider-command.js';
import type { ProviderCommandResult } from '../src/shared/provider-command.js';
import { ProviderCommandGate, commandLane, commandScript } from './provider-command.js';
import { WEB_MARK, webCommandConfirmed } from './web-command-state.js';
import { YandexTimelineGuard, yandexSameIdentity } from './yandex-timeline.js';

interface Guest {
  id: number;
  site: WebSiteId;
  owner: BrowserWindow;
  view: WebContentsView;
  state: WebSiteState;
  poll?: ReturnType<typeof setInterval>;
  shown: boolean;
  /** Current cover: one per mirrored track, so a stale fetch can be dropped. */
  cover?: { key: string; id: string; track: WebCoverTrack; pending: boolean; retryAt?: number };
  verifiedCover?: { id: string; track: WebCoverTrack };
  reading: boolean;
  /** Consecutive probes that found no player bar, so a redesign is reported once. */
  watch: PlayerWatch;
  /** Where the site's own transport was last seen, so a command can press it. */
  controls?: WebControls;
  /** The page has been told its pane is away and must keep playing. */
  parked: boolean;
  /** A failed pane is reloaded once by itself before it is ever reported as broken. */
  retried: boolean;
  /** The document that really finished loading; an attempted address is never enough. */
  loaded: string;
  documentGeneration: number;
  spotifyWebRetries: Set<string>;
  spotifyWebRetryTarget?: string;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
  private readonly covers = new WebCoverCache();
  private readonly resetting = new Set<WebSiteId>();
  private readonly failedReset = new Map<WebSiteId, { owner: BrowserWindow; id: number; contents?: Electron.WebContents }>();

  private readonly resetMarkers: WebSessionResetMarkers;
  constructor(profileRoot: () => string) { this.resetMarkers = new WebSessionResetMarkers(profileRoot); }

  artwork(id: string) {
    return this.covers.get(id);
  }

  private partition(site: WebSiteId) {
    const config = WEB_SITE_CONFIG[site];
    let isolated = this.sessions.get(site);
    if (!isolated) {
      isolated = session.fromPartition(config.partition, { cache: true });
      // A service page is third-party content: it may go fullscreen and copy a link, but it
      // never gets the microphone or the camera. Playback needs no capture permission, so
      // granting `media` here would only allow a page to record without the user asking.
      isolated.setPermissionRequestHandler((contents, permission, callback, details) => {
        callback(details.isMainFrame && !!webPlayerUrl(site, contents.getURL())
          && !!webPlayerUrl(site, details.requestingUrl) && (permission === 'fullscreen' || permission === 'clipboard-sanitized-write'));
      });
      isolated.setPermissionCheckHandler((contents, permission, origin, details) =>
        permission === 'fullscreen' && details.isMainFrame && !!contents && !!webPlayerUrl(site, contents.getURL())
        && !!webPlayerUrl(site, details.requestingUrl ?? origin));
      isolated.setDevicePermissionHandler(() => false);
      isolated.setDisplayMediaRequestHandler((_request, callback) => callback({}));
      isolated.on('will-download', (event) => event.preventDefault());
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
    if (!site || typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0 || this.resetting.has(site)) return false;
    const failedReset = this.failedReset.get(site);
    if (failedReset || this.resetMarkers.pending(site)) {
      this.failedReset.set(site, { ...failedReset, owner, id });
      this.reportResetFailure(owner, id);
      return true;
    }
    const existing = this.guests.get(id);
    if (existing && (existing.site !== site || existing.owner !== owner)) return false;
    const safe = webGuestUrl(site, url === '' || url == null ? webSiteHome(site) : url);
    if (!safe) return false;
    const explicit = url !== '' && url != null;
    const target = explicit ? webItemUrl(site, safe.href) : safe.href;
    if (!target) return false;
    // Coming back to a service Luma already opened is not a reload: the same guest is
    // brought forward, so a track that kept playing is still at its own position.
    const parked = this.bySite.get(`${owner.id}:${site}`);
    if (parked && !parked.view.webContents.isDestroyed()) {
      this.reuse(parked, id, bounds);
      return !explicit || parked.view.webContents.getURL() === target || this.load(parked, target);
    }
    const view = new WebContentsView({
      webPreferences: {
        session: this.partition(site),
        preload: fileURLToPath(new URL('./web-media-preload.cjs', import.meta.url)),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        webSecurity: true,
        webviewTag: false,
        backgroundThrottling: false,
      },
    });
    const guest: Guest = {
      id, site, owner, view, shown: false, reading: false, parked: false, retried: false, loaded: '', documentGeneration: 0,
      watch: { silent: 0 }, spotifyWebRetries: new Set(),
      state: { host: '', phase: 'loading', back: false, signIn: false },
    };
    this.guests.set(id, guest);
    this.bySite.set(`${owner.id}:${site}`, guest);
    const contents = view.webContents;
    contents.setAudioMuted(true);
    const publish = () => this.publishSite(guest);
    // Spotify and Yandex open album and playlist pages in a popup window; Luma keeps
    // every press inside the same guest so the music plays where the tab is.
    contents.setWindowOpenHandler(({ url, postBody }) => {
      if (!postBody && webGuestUrl(site, url)) this.load(guest, url);
      return { action: 'deny' };
    });
    contents.on('will-attach-webview', (event) => event.preventDefault());
    const guard = (event: Electron.Event<Electron.WebContentsWillFrameNavigateEventParams | Electron.WebContentsWillRedirectEventParams>) => {
      if (event.isMainFrame && !webGuestUrl(site, event.url)) event.preventDefault();
    };
    contents.on('will-frame-navigate', guard);
    contents.on('will-redirect', guard);
    contents.on('will-navigate', (event) => {
      if (!webGuestUrl(site, event.url)) event.preventDefault();
    });
    contents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
      if (!isMainFrame) return;
      this.commandGate(guest).invalidate();
      // The WebContents-wide loading event can also be raised by an iframe.
      // Only a new main document may invalidate and mute the current player.
      if (isSameDocument) return;
      guest.loaded = '';
      guest.controls = undefined;
      guest.cover = undefined;
      guest.verifiedCover = undefined;
      guest.documentGeneration++;
      contents.setAudioMuted(true);
      this.publish(guest, { track: undefined, sample: undefined, playbackPlaying: undefined, playbackReadAt: undefined, playbackCanPause: undefined, cover: undefined });
    });
    contents.on('dom-ready', () => {
      if (!this.commitDocument(guest)) return;
      this.applyCosmetics(guest);
      if (site === 'spotify' && this.playerPage(guest)) void this.checkProtectedAudio(guest);
      // A page that reloaded while its pane was closed is told again where it lives.
      if (guest.parked && this.playerPage(guest)) void contents.executeJavaScript(webParkScript(true), true).catch(() => {});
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
    contents.on('did-fail-load', (_event, code, description, address, isMainFrame) => {
      // -3 is an aborted navigation: the page moved on by itself while starting, which is
      // how both Яндекс Музыка and Spotify begin. It is not a failed pane.
      if (!isMainFrame || code === -3 || code === 0 || contents.isDestroyed()) return;
      const current = contents.getURL();
      // A superseded navigation, or one that already landed on the service's own page.
      if (webGuestUrl(site, current) && current !== address) return this.syncPhase(guest);
      this.publish(guest, { phase: 'failed', error: readWebFailure(code, description) });
    });
    contents.on('media-started-playing', () => void this.read(guest));
    contents.on('media-paused', () => void this.read(guest));
    contents.on('did-navigate', publish);
    contents.on('did-navigate-in-page', (_event, _url, isMainFrame) => {
      if (!isMainFrame || !this.commitDocument(guest)) return;
      guest.documentGeneration++;
      guest.controls = undefined;
      publish();
      this.applyCosmetics(guest);
      void this.read(guest);
    });
    contents.on('did-finish-load', () => {
      if (this.commitDocument(guest)) this.applyCosmetics(guest);
    });
    const box = readWebBounds(bounds, owner.webContents.getZoomFactor());
    view.setBounds(box ?? { x: 0, y: 0, width: 0, height: 0 });
    view.setVisible(false);
    // A service that redirects itself right after start rejects its first loadURL with
    // ERR_ABORTED. That is a normal start: report what the page really is, not the abort.
    void contents.loadURL(target).catch((error: unknown) => {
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

  private playerPage(guest: Guest) {
    const contents = guest.view.webContents;
    return this.guests.get(guest.id) === guest && !this.resetting.has(guest.site) && !contents.isDestroyed()
      && guest.loaded === contents.getURL() && !!webPlayerUrl(guest.site, guest.loaded);
  }

  private commitDocument(guest: Guest) {
    const contents = guest.view.webContents;
    if (this.guests.get(guest.id) !== guest || contents.isDestroyed()) return false;
    const url = webGuestUrl(guest.site, contents.getURL());
    if (!url) {
      guest.loaded = '';
      guest.controls = undefined;
      parkGuestSurface(guest.owner, guest.view);
      contents.setAudioMuted(true);
      this.publish(guest, { phase: 'failed', host: '', back: false, signIn: false, track: undefined, cover: undefined });
      return false;
    }
    guest.loaded = url.href;
    const player = !!webPlayerUrl(guest.site, url.href);
    if (!player) {
      guest.controls = undefined;
      this.publish(guest, { track: undefined, sample: undefined, playbackPlaying: undefined, playbackReadAt: undefined, playbackCanPause: undefined, cover: undefined });
    }
    if (guest.shown && !guest.owner.isDestroyed()) {
      mountGuestSurface(guest.owner, guest.view, guest.view.getBounds());
    }
    contents.setAudioMuted(!player);
    return true;
  }

  /** Capability check only. Never request a license, identifier or persistent session. */
  private async checkProtectedAudio(guest: Guest) {
    const generation = guest.documentGeneration;
    const unsupported = await guest.view.webContents.executeJavaScriptInIsolatedWorld(1482, [{ code: `
      (async () => {
        if (location.origin !== 'https://open.spotify.com') return;
        if (!navigator.requestMediaKeySystemAccess) return true;
        try {
          await navigator.requestMediaKeySystemAccess('com.widevine.alpha', [{
            initDataTypes: ['cenc'], distinctiveIdentifier: 'not-allowed', persistentState: 'not-allowed',
            audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"' }]
          }]);
          return false;
        } catch (error) {
          if (error.name === 'NotSupportedError') return true;
        }
      })()` }]).catch(() => undefined);
    if (typeof unsupported === 'boolean' && generation === guest.documentGeneration && this.playerPage(guest)) {
      this.publish(guest, { spotifyProtectedAudioUnavailable: unsupported });
    }
  }

  private applyCosmetics(guest: Guest) {
    const contents = guest.view.webContents;
    if (!this.playerPage(guest)) return;
    const code = webCosmeticScript(guest.site);
    void contents.executeJavaScript(code, true).catch(() => {});
  }

  private publishSite(guest: Guest) {
    if (guest.view.webContents.isDestroyed()) return;
    const url = webGuestUrl(guest.site, guest.view.webContents.getURL());
    const host = url?.hostname ?? '';
    const handoffItem = guest.site === 'spotify' ? spotifyWebRetryUrl(url?.href) : undefined;
    const retryItem = guest.spotifyWebRetryTarget;
    const retryOnItem = !!retryItem && webItemUrl('spotify', url?.href) === retryItem;
    this.publish(guest, {
      host,
      back: !!this.backEntry(guest),
      signIn: WEB_SITE_CONFIG[guest.site].auth.includes(host),
      ...(guest.site === 'spotify' ? { appHandoff: !!handoffItem, appHandoffRetryUsed: !!handoffItem && guest.spotifyWebRetries.has(handoffItem), spotifyWebRetryAwaitingPlayback: retryOnItem && !handoffItem } : {}),
    });
  }

  layout(owner: BrowserWindow, id: unknown, bounds: unknown, foreground?: unknown) {
    const guest = this.find(owner, id);
    if (!guest || guest.view.webContents.isDestroyed()) return false;
    const box = readWebBounds(bounds, guest.owner.webContents.getZoomFactor());
    if (guest.site === 'youtube' && this.playerPage(guest)) {
      const video = !!box && foreground !== false && (bounds as {video?:boolean})?.video === true && guest.state.video;
      // Reuse the official player, including its controls. Never create a second stream.
      void guest.view.webContents.executeJavaScript(`(() => {
        if (location.hostname !== 'music.youtube.com') return;
        document.getElementById('luma-stage-style')?.remove();
        if (!${!!video} || !document.querySelector('ytmusic-player video, #movie_player video')) return;
        const style = document.createElement('style');
        style.id = 'luma-stage-style';
        style.textContent = 'ytmusic-player-page:not([hidden]) ytmusic-player {position:fixed!important; inset:0!important; width:100vw!important; height:100vh!important; z-index:100!important; background:black}';
        document.head.append(style);
      })()`).catch(() => {});
    }
    if (foreground === false || !box) {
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
    if (!webGuestUrl(guest.site, url) || url !== guest.loaded) return;
    if (guest.state.phase !== 'ready' || guest.state.error) this.publish(guest, { phase: 'ready', error: undefined });
  }

  /** A page that failed while nobody was looking is reloaded once, without a notice. */
  private retry(guest: Guest) {
    const contents = guest.view.webContents;
    if (contents.isDestroyed() || guest.state.phase !== 'failed' || guest.retried) return;
    guest.retried = true;
    if (contents.getURL() === guest.loaded && webGuestUrl(guest.site, guest.loaded)) { contents.reload(); return; }
    this.load(guest, webSiteHome(guest.site));
  }

  /** Puts the guest back on screen at its pane's box, above every other guest. */
  private mount(guest: Guest, box: WebBounds) {
    const owner = guest.owner;
    if (owner.isDestroyed() || guest.view.webContents.isDestroyed()) return;
    const contents = guest.view.webContents;
    if (!contents.getURL() || webGuestUrl(guest.site, contents.getURL())) mountGuestSurface(owner, guest.view, box);
    else { parkGuestSurface(owner, guest.view); guest.view.setBounds(box); }
    const player = this.playerPage(guest);
    contents.setAudioMuted(!player);
    if (guest.parked && player) void contents.executeJavaScript(webParkScript(false), true).catch(() => {});
    guest.parked = false;
  }

  /** Keep the playback document alive without exposing its offscreen controls. */
  private park(guest: Guest) {
    const contents = guest.view.webContents;
    if (contents.isDestroyed()) return;
    const player = this.playerPage(guest);
    contents.setAudioMuted(!player);
    // Keep the last viewport while hidden: a zero-sized page drops desktop controls.
    // Mark parking before removal; the site must not deliberately pause on hiding.
    if (!guest.parked) {
      guest.parked = true;
      if (player) void contents.executeJavaScript(webParkScript(true), true).catch(() => {});
    }
    parkGuestSurface(guest.owner, guest.view);
  }

  close(owner?: BrowserWindow, id?: unknown) {
    for (const guest of [...this.guests.values()]) {
      if (owner && guest.owner !== owner) continue;
      if (id !== undefined && guest.id !== id) continue;
      this.dispose(guest);
    }
    return true;
  }

  private dispose(guest: Guest, announce = true) {
    this.guests.delete(guest.id);
    const key = `${guest.owner.id}:${guest.site}`;
    if (this.bySite.get(key) === guest) this.bySite.delete(key);
    if (guest.poll) clearInterval(guest.poll);
    guest.cover = undefined;
    guest.verifiedCover = undefined;
    if (!guest.owner.isDestroyed()) parkGuestSurface(guest.owner, guest.view);
    if (!guest.view.webContents.isDestroyed()) {
      guest.view.webContents.setAudioMuted(true);
      guest.view.webContents.close({ waitForBeforeUnload: false });
    }
    if (announce) this.publish(guest, { phase: 'closed' });
  }

  private readonly commandGates = new WeakMap<Guest, ProviderCommandGate>();
  private readonly timelines = new WeakMap<Guest, YandexTimelineGuard>();

  private timeline(guest: Guest) {
    let guard = this.timelines.get(guest);
    if (!guard) { guard = new YandexTimelineGuard(); this.timelines.set(guest, guard); }
    return guard;
  }

  private commandGate(guest: Guest) {
    let gate = this.commandGates.get(guest);
    if (!gate) { gate = new ProviderCommandGate(); this.commandGates.set(guest, gate); }
    return gate;
  }

  cancelCommand(owner: BrowserWindow, id: unknown, requestId: unknown) {
    const guest = this.find(owner, id);
    if (guest) this.commandGate(guest).cancel(requestId);
  }

  async command(owner: BrowserWindow, id: unknown, action: unknown, ratio?: unknown) {
    const guest = this.find(owner, id);
    const command = readWebAction(action);
    if (!guest || !command || guest.view.webContents.isDestroyed()) return false;
    const contents = guest.view.webContents;
    if (command === 'back') {
      if (!this.backEntry(guest)) return false;
      contents.navigationHistory.goBack();
      return true;
    }
    if (command === 'reload') {
      const current = contents.getURL();
      // Reloading the handoff page just repeats its instruction to open the app.
      if (guest.site === 'spotify' && spotifyAppHandoff(current)) return false;
      return this.load(guest, current || webSiteHome(guest.site));
    }
    if (command === 'home') return this.load(guest, webSiteHome(guest.site));
    if (command === 'login') return this.load(guest, WEB_SITE_CONFIG[guest.site].login);
    if (command === 'retry-web') {
      const current = contents.getURL();
      const target = guest.site === 'spotify' && guest.loaded === current && guest.state.phase === 'ready'
        ? spotifyWebRetryUrl(current, guest.spotifyWebRetries) : undefined;
      if (!target) return false;
      guest.spotifyWebRetryTarget = target;
      if (!this.load(guest, target)) {
        guest.spotifyWebRetryTarget = undefined;
        return false;
      }
      rememberSpotifyWebRetry(guest.spotifyWebRetries, target);
      this.publish(guest, { appHandoffRetryUsed: true });
      return true;
    }
    if (command === 'browser') {
      if (guest.site === 'youtube' || guest.site === 'soundcloud' || guest.site === 'apple') {
        return shell.openExternal(webSiteHome(guest.site)).then(() => true, () => false);
      }
      const current = contents.getURL();
      if (guest.site !== 'spotify' || this.resetting.has(guest.site) || (!webPlayerUrl(guest.site, current) && !spotifyAppHandoff(current))) return false;
      return shell.openExternal(spotifyBrowserUrl(current)).then(() => true, () => false);
    }
    return await this.commandTracked(owner, id, action, ratio, { id: randomUUID(), expiresAt: Date.now() + 4000 }) === 'applied';
  }

  async commandTracked(owner: BrowserWindow, id: unknown, action: unknown, value: unknown, raw: unknown): Promise<ProviderCommandResult> {
    const guest = this.find(owner, id), command = readWebAction(action), request = readProviderCommandRequest(raw);
    if (!request) return 'cancelled';
    if (!guest || !command || ['back', 'reload', 'home', 'login', 'browser', 'retry-web'].includes(command) || !this.playerPage(guest)) return 'rejected';
    const ratio = typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : undefined;
    if ((command === 'seek' || command === 'volume') && ratio === undefined) return 'rejected';
    const contents = guest.view.webContents, url = contents.getURL();
    const document = guest.documentGeneration;
    const expected = guest.site === 'yandex' && command === 'seek' ? guest.state.track : undefined;
    const timeline = guest.site === 'yandex' ? this.timeline(guest) : undefined;
    const readSnapshot = (rawSnapshot: unknown) => {
      const probe = readWebProbe(rawSnapshot);
      return probe && timeline ? timeline.check(probe, document) : probe;
    };
    if (guest.site === 'yandex' && command === 'seek' && (!expected?.duration || !expected.transport?.seek)) return 'unconfirmed';
    const lease = this.commandGate(guest).begin(commandLane(command), request,
      () => this.playerPage(guest) && contents.getURL() === url && guest.documentGeneration === document);
    try {
      const snapshotScript = webInspectScript(guest.site);
      const sample = contents.executeJavaScript(`({ originTime: performance.timeOrigin, probe: (${snapshotScript}) })`, true)
        .catch(() => undefined);
      const first = await Promise.race([sample, delay(1200).then(() => undefined)]);
      if (!lease.live()) return 'cancelled';
      const before = readSnapshot(first?.probe);
      if (!before || (!before.title && command !== 'pause') || typeof first?.originTime !== 'number' || !Number.isFinite(first.originTime)) return 'unconfirmed';
      if ((command === 'pause' || command === 'toggle' || (command === 'play' && !before.mediaResume)) && !before.playbackKnown) return 'unconfirmed';
      if (command === 'pause' && !before.playing) {
        return !contents.isAudioMuted() && contents.isCurrentlyAudible() ? 'unconfirmed' : 'applied';
      }
      if (command === 'play' && before.playing) return 'applied';
      if (expected) {
        const beforeIdentity = { ...splitCredit(before.title, before.artist), titleLink: webTrackLink(guest.site, before.titleLink) };
        if (!yandexSameIdentity({ ...expected, titleLink: expected.link }, beforeIdentity)
          || before.duration === undefined || Math.abs(before.duration - (expected.duration ?? 0)) > 2
          || (!before.controls.progress && before.mediaSeekable !== true)) return 'unconfirmed';
      }
      const mark = WEB_MARK[command];
      if (command === 'like' && ['youtube', 'soundcloud', 'apple'].includes(guest.site)) {
        const shown = guest.state.track;
        const current = splitCredit(before.title, before.artist);
        if (!shown || shown.title !== current.title || shown.artist !== current.artist || shown.liked !== before.liked) return 'unconfirmed';
      }
      const mode = command === 'repeat' || command === 'shuffle';
      if ((mode && !before.controls[command]) || (mark && before[mark] === undefined)
        || (command === 'seek' && (before.duration === undefined || before.duration <= 0))) return 'unconfirmed';
      const press = command === 'seek' ? webSeekScript(guest.site, ratio!)
        : command === 'volume' || command === 'mute' ? webLevelScript(guest.site, command, ratio)
          : webActionScript(guest.site, command);
      // The page can change tracks or pause between IPC round trips. Re-check synchronously in
      // the same document immediately before the single gesture, rather than replay old coordinates.
      const rawTrack = first.probe;
      const checkTrack = !!mark || command === 'seek' || command === 'play' || command === 'toggle';
      const checkPlaying = command === 'play' || command === 'pause' || command === 'toggle';
      const script = `(() => { const live = (${snapshotScript}); if (!live) return false;
        if (${checkTrack} && (live.title !== ${JSON.stringify(rawTrack.title)} || live.artist !== ${JSON.stringify(rawTrack.artist)}
          || live.titleLink !== ${JSON.stringify(rawTrack.titleLink)})) return false;
        if (${mode || command === 'like'} && live[${JSON.stringify(mark)}] !== ${JSON.stringify(mark ? before[mark] : undefined)}) return false;
        if (${checkPlaying} && !live.playbackKnown && !(${command === 'play'} && live.mediaResume)) return false;
        if (${command === 'toggle'} && live.playing !== ${before.playing}) return false;
        if (${command === 'play' || command === 'pause'} && live.playing === ${command === 'play'}) return true;
        if (${!!expected} && (typeof live.duration !== 'number' || Math.abs(live.duration - ${JSON.stringify(before.duration ?? 0)}) > 2
          || !(live.controls.progress || live.mediaSeekable))) return false;
        return (${press}); })()`;
      const guarded = commandScript(script, url, first.originTime, request.expiresAt);
      if (!lease.live()) return 'cancelled';
      const pressed = await Promise.race([
        contents.executeJavaScript(guarded, true).catch(() => undefined),
        delay(Math.max(0, request.expiresAt - Date.now())).then(() => undefined),
      ]);
      if (!lease.live()) return 'cancelled';
      if (pressed !== true) return pressed === false ? 'rejected' : 'unconfirmed';
      for (const wait of [160, 300, 540, 800]) {
        await delay(wait);
        if (!lease.live()) return 'cancelled';
        const rawAfter = await Promise.race([
          contents.executeJavaScript(commandScript(snapshotScript, url, first.originTime, request.expiresAt), true).catch(() => undefined),
          delay(350).then(() => undefined),
        ]);
        if (!lease.live()) return 'cancelled';
        const after = readSnapshot(rawAfter);
        if (expected && after && (after.duration === undefined || Math.abs(after.duration - (before.duration ?? 0)) > 2)) continue;
        if (after && (!(command === 'pause' || command === 'play' || command === 'toggle') || after.playbackKnown) && webCommandConfirmed(command, before, after, ratio)) return 'applied';
      }
      return 'unconfirmed';
    } catch { return lease.live() ? 'unconfirmed' : 'cancelled'; }
    finally { lease.done(); void this.read(guest); }
  }

  /** Luma's own playback took over: every service guest goes quiet. */
  pause(owner: BrowserWindow) {
    for (const guest of [...this.guests.values()]) {
      if (guest.owner !== owner || guest.state.playbackPlaying !== true) continue;
      void this.command(owner, guest.id, 'pause');
    }
    return true;
  }

  private backEntry(guest: Guest) {
    const history = guest.view.webContents.navigationHistory;
    if (!history.canGoBack()) return;
    return webGuestUrl(guest.site, history.getEntryAtIndex(history.getActiveIndex() - 1)?.url);
  }

  private load(guest: Guest, url: string) {
    const contents = guest.view.webContents;
    const safe = webGuestUrl(guest.site, url);
    if (!safe || this.guests.get(guest.id) !== guest || this.resetting.has(guest.site) || contents.isDestroyed()) return false;
    void contents.loadURL(safe.href).catch(() => {});
    return true;
  }


  private reuse(guest: Guest, id: number, bounds: unknown) {
    if (guest.id !== id) {
      this.guests.delete(guest.id);
      guest.id = id;
      this.guests.set(id, guest);
    }
    // The new pane may have missed the states sent to the old one, and a state that says
    // «failed» is re-read from the page itself before it is ever shown again.
    this.syncPhase(guest);
    this.publish(guest, {});
    void this.read(guest);
    const box = readWebBounds(bounds, guest.owner.webContents.getZoomFactor());
    if (box) { this.mount(guest, box); guest.shown = true; }
  }

  private reportResetFailure(owner: BrowserWindow, id: number) {
    if (owner.isDestroyed() || owner.webContents.isDestroyed()) return;
    const state: WebSiteState = { phase: 'failed', host: '', back: false, signIn: false, resetFailed: true };
    owner.webContents.send('web-site:state', id, state);
  }

  /** No guest can reload the same partition until reset completes successfully. */
  async reset(owner: BrowserWindow, id: unknown) {
    if (typeof id !== 'number') return false;
    const guest = this.find(owner, id);
    const site = guest?.site ?? [...this.failedReset].find(([, current]) => current.owner === owner && current.id === id)?.[0];
    if (!site || this.resetting.has(site)) return false;
    this.resetting.add(site);
    const contents = guest?.view.webContents ?? this.failedReset.get(site)?.contents;
    try {
      // If the marker itself cannot be saved, still close the guest and attempt a verified reset.
      await this.resetMarkers.begin(site).catch(() => {});
      if (contents) {
        await new Promise<void>((resolve, reject) => {
          if (contents.isDestroyed()) { if (guest) this.dispose(guest, false); resolve(); return; }
          const done = () => { clearTimeout(timer); resolve(); };
          const timer = setTimeout(() => {
            contents.removeListener('destroyed', done);
            reject(new Error('Guest did not close'));
          }, 3000);
          contents.once('destroyed', done);
          if (guest) this.dispose(guest, false);
          else contents.close({ waitForBeforeUnload: false });
        });
      }
      this.covers.deleteSite(site);
      await clearWebSession(this.partition(site));
      await this.resetMarkers.finish(site);
      this.failedReset.delete(site);
      if (!owner.isDestroyed() && !owner.webContents.isDestroyed()) {
        const state: WebSiteState = { phase: 'closed', host: '', back: false, signIn: false };
        owner.webContents.send('web-site:state', id, state);
      }
      return true;
    } catch {
      this.failedReset.set(site, { owner, id, contents });
      this.reportResetFailure(owner, id);
      return false;
    } finally { this.resetting.delete(site); }
  }

  async repost(owner: BrowserWindow, id: unknown, link: unknown, ru: unknown) {
    const guest = this.find(owner, id);
    if (!guest || guest.site !== 'soundcloud' || !this.playerPage(guest) || !link ||
        guest.state.track?.link !== link || webTrackLink('soundcloud', link) !== link) return false;
    const generation = guest.documentGeneration;
    const answer = await dialog.showMessageBox(owner, {
      type: 'question', message: ru === true ? 'Сделать репост в SoundCloud?' : 'Repost on SoundCloud?',
      detail: String(link), buttons: ru === true ? ['Отмена','Репост'] : ['Cancel','Repost'], defaultId: 0, cancelId: 0
    });
    if (answer.response !== 1) return 'cancelled';
    if (this.find(owner,id) !== guest || generation !== guest.documentGeneration || !this.playerPage(guest)) return false;
    const script = `(() => {
      const current = (${webInspectScript('soundcloud')});
      if (!current?.titleLink) return false;
      const url = new URL(current.titleLink);
      if (url.origin + url.pathname.replace(/\\/$/, '') !== ${JSON.stringify(link)}) return false;
      return (${webActionScript('soundcloud','repost')});
    })()`;
    return await guest.view.webContents.executeJavaScript(script, true).catch(() => false) === true;
  }

  /** Re-check the current title link at copy time; never hand back the guest's tab URL. */
  async shareLink(owner: BrowserWindow, id: unknown) {
    const guest = this.find(owner, id);
    if (!guest || guest.state.phase !== 'ready' || guest.state.signIn) return undefined;
    const result = await this.probe(guest);
    if (!result?.title || this.find(owner, id) !== guest) return undefined;
    return webTrackLink(guest.site, result.titleLink);
  }

  private async read(guest: Guest) {
    const contents = guest.view.webContents;
    // A parked guest may start again from system media controls. Keep observing it
    // even while its own tab is hidden and the last reading was paused.
    if (guest.reading || !this.playerPage(guest)) return;
    guest.reading = true;
    try {
      const probe = await this.probe(guest);
      const result = probe && guest.site === 'yandex' ? this.timeline(guest).observe(probe, guest.documentGeneration) : probe;
      if (!this.playerPage(guest)) return;
      const audible = !contents.isAudioMuted() && contents.isCurrentlyAudible();
      const sample = { guest: contents.id, at: performance.now(), audible };
      if (guest.spotifyWebRetryTarget && (audible || result?.playing)
        && webItemUrl('spotify', contents.getURL()) === guest.spotifyWebRetryTarget) {
        guest.spotifyWebRetryTarget = undefined;
        this.publishSite(guest);
      }
      if (!result) {
        // A missing DOM probe is not a newer track read. Keep host listening time
        // independent, but do not extend stale metadata while the page is silent.
        if (audible) guest.cover = undefined;
        this.publish(guest, { sample, ...(audible ? { playbackPlaying: true, playbackReadAt: Date.now(), track: undefined, cover: undefined } : {}) });
        return;
      }
      // A page that answers with no player bar for long enough is a service that changed its
      // layout or lost the session; say so once instead of retrying into the void.
      const watch = nextPlayerWarning(guest.watch, { found: Boolean(result.title || result.artist || result.controls.toggle) }, Date.now());
      guest.watch = watch.watch;
      if (watch.warn !== guest.state.warn) this.publish(guest, { warn: watch.warn });
      const link = webTrackLink(guest.site, result.titleLink);
      // The service's own marks travel with the track: Luma only offers a switch the site
      // renders for this very track, and its state is the state the site shows.
      const credit = splitCredit(result.title, result.artist);
      const playbackPlaying = result.playing || audible;
      const canPause = result.mediaTransport === true || !!result.controls.toggle;
      const canPlay = result.mediaResume === true || !!result.controls.toggle;
      const track = credit.title ? {
        title: credit.title,
        artist: credit.artist,
        playing: playbackPlaying,
        ...(link ? { link } : {}),
        ...(result.position === undefined ? {} : { position: Math.round(result.position * 10) / 10 }),
        ...(result.duration ? { duration: Math.round(result.duration * 10) / 10 } : {}),
        ...(result.liked === undefined ? {} : { liked: result.liked }),
        ...(result.disliked === undefined ? {} : { disliked: result.disliked }),
        ...(result.favorite === undefined ? {} : { favorite: result.favorite }),
        ...(result.shuffle === undefined ? {} : { shuffle: result.shuffle }),
        ...(result.repeat === undefined ? {} : { repeat: result.repeat }),
        ...(result.controls.repeat && result.repeat !== undefined ? { canRepeat: true } : {}),
        ...(result.controls.shuffle && result.shuffle !== undefined ? { canShuffle: true } : {}),
        transport: {
          toggle: playbackPlaying ? canPause : canPlay,
          previous: !!result.controls.previous,
          next: !!result.controls.next,
          seek: !!result.controls.progress || result.mediaSeekable === true,
        },
        ...(result.volume === undefined ? {} : { volume: Math.round(result.volume * 100) / 100 }),
        ...(result.muted === undefined ? {} : { muted: result.muted }),
      } : undefined;
      guest.controls = result.controls;
      this.publishSite(guest);
      const cover = this.prepareCover(guest, result, { ...credit, link, duration: result.duration });
      // A new track and its placeholder or validated cover travel in the same IPC state.
      this.publish(guest, { track, cover, queue: result.queue, video: result.video, playbackPlaying, playbackReadAt: Date.now(), playbackCanPause: canPause, sample });
      // A page that answers with a track is loaded, whatever an earlier event claimed.
      if (guest.state.phase !== 'ready') this.publish(guest, { phase: 'ready', error: undefined });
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
    if (!this.playerPage(guest)) return undefined;
    const document = guest.documentGeneration;
    const answer = contents.executeJavaScript(webInspectScript(guest.site), true).catch(() => undefined);
    const raw = await Promise.race([answer, delay(1_050).then(() => undefined)]);
    return this.playerPage(guest) && guest.documentGeneration === document ? readWebProbe(raw) : undefined;
  }

  /** Return only cached artwork for the exact snapshot; fetch asynchronously on a miss. */
  private prepareCover(guest: Guest, result: WebProbeResult, track: WebCoverTrack) {
    const urls = track.title ? webCoverCandidates(result.artwork, guest.site) : [];
    // Keep the last decoded image independent of the current candidate URLs. The
    // parked player may switch artwork sources on pause, even on the same track.
    const verified = guest.verifiedCover;
    const identity = guest.site === 'yandex' && verified ? webCoverTrackIdentity(verified.track, track) : 'unknown';
    const retained = identity === 'same' && verified && this.covers.get(verified.id) ? webCoverUrl(verified.id) : undefined;
    // A partial probe must not erase the last proof. Do not send its cover until
    // a later probe confirms the same recording; discard it on conflicting evidence.
    if (identity === 'different' || (identity === 'same' && !retained)) guest.verifiedCover = undefined;
    if (!urls.length) {
      guest.cover = undefined;
      return retained;
    }
    const key = JSON.stringify([track.link, track.title, track.artist, urls]);
    if (guest.cover?.key === key) {
      const current = guest.cover;
      // The exact artwork URLs, link and credit still agree. A cover often arrives
      // before the duration during Next; remember the stronger sighting while that
      // evidence is present, so a later paused probe without artwork can match it.
      if (guest.site === 'yandex' && !(current.track.duration && current.track.duration > 0) && track.duration && track.duration > 0) {
        current.track = { ...current.track, duration: track.duration };
      }
      if (this.covers.get(current.id)) {
        if (guest.site === 'yandex') guest.verifiedCover = { id: current.id, track: current.track };
        return webCoverUrl(current.id);
      }
      if (current.pending || (current.retryAt ?? 0) > Date.now()) return retained;
    }
    const cover: NonNullable<Guest['cover']> = { key, id: randomUUID(), track, pending: true };
    guest.cover = cover;
    void this.loadCover(guest, cover, urls).catch(() => {});
    return retained;
  }

  private async loadCover(guest: Guest, cover: NonNullable<Guest['cover']>, urls: string[]) {
    for (const url of urls) {
      const image = await this.fetchCover(guest.site, url);
      if (this.guests.get(guest.id) !== guest || guest.cover !== cover || !this.playerPage(guest)) return;
      if (!image || !this.covers.put(guest.site, cover.id, image)) continue;
      cover.pending = false;
      if (guest.site === 'yandex') guest.verifiedCover = { id: cover.id, track: cover.track };
      this.publish(guest, { cover: webCoverUrl(cover.id) });
      return;
    }
    cover.pending = false;
    cover.retryAt = Date.now() + 30_000;
  }

  private async fetchCover(site: WebSiteId, url: string): Promise<WebCover | undefined> {
    try {
      return await readWebCover(await this.partition(site).fetch(url, {
        signal: AbortSignal.timeout(6_000), redirect: 'error', credentials: 'omit',
      }));
    } catch { return undefined; }
  }
}

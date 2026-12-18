/**
 * Each site is driven through its own markup. Luma keeps one adapter per service: the
 * selectors of that service's player bar, the switches it renders and the way it reports
 * time. Controls are pressed inside the page (a real click on the site's own button), so
 * a command works whether or not the pane happens to be on screen; coordinates are only
 * used for the one gesture a page refuses to accept from script — a seek on its bar.
 */
import type { WebSiteId } from '../src/shared/web-site.js';
import { LOGIC } from './site-selectors.js';
import type { WebBar, WebControls, WebPoint } from './site-selectors.js';

// Types stay exported from here: the rest of the Electron half already imports them from this module.
export type { WebBar, WebControls, WebPoint, SiteLogic } from './site-selectors.js';

/**
 * The page half of an adapter. Serialized into the guest, so it may only use its own
 * arguments: the action to press (or `seek` with a fraction), and the selector table.
 * Reading returns a plain snapshot; pressing returns a boolean.
 */
function guestPage(action: string | null, ratio: number | null, logic: any) {
  const doc: any = document;
  const all = (selectors: string[]) => selectors.flatMap((selector) => {
    try { return [...doc.querySelectorAll(selector)] as any[]; } catch { return []; }
  });
  const laidOut = (el: any) => {
    if (!el) return false;
    const box = el.getBoundingClientRect();
    return box.width > 3 && box.height > 3;
  };
  const onScreen = (el: any) => {
    if (!laidOut(el)) return false;
    const box = el.getBoundingClientRect();
    return box.bottom > 0 && box.right > 0 && box.top < innerHeight && box.left < innerWidth;
  };
  const usable = (el: any) => !!el && !el.matches(':disabled')
    && !el.closest('[inert], [hidden], [aria-hidden="true"], [aria-disabled="true"]')
    && !['hidden', 'collapse'].includes(getComputedStyle(el).visibility)
    && getComputedStyle(el).display !== 'none';
  const matchesInPlayer = (selectors: string[], allowUniqueUnscoped = true) => {
    const matches = [...new Set(all(selectors))].filter(laidOut);
    const roots = all(logic.roots).filter((root) => laidOut(root) && usable(root));
    const visibleRoots = roots.filter(onScreen);
    const scoped = matches.filter((el) => (visibleRoots.length ? visibleRoots : roots).some((root) => root.contains(el)));
    if (roots.length) return scoped;
    return allowUniqueUnscoped && matches.length === 1 ? matches : [];
  };
  const find = (selectors: string[]) => {
    return matchesInPlayer(selectors).find(usable) || null;
  };
  const labelOf = (el: any) => `${(el && (el.getAttribute('aria-label') || el.getAttribute('title'))) || ''}`.toLowerCase();
  const plays = (el: any): boolean | undefined => {
    if (!el) return undefined;
    const id = el.getAttribute('data-test-id');
    const referenced = (el.getAttribute('aria-labelledby') ?? '').trim().split(/\s+/u)
      .map((id: string) => doc.getElementById(id)?.textContent ?? '').join(' ');
    const labels = [referenced, ...['aria-label', 'title', 'data-tooltip', 'data-tooltip-content'].map((name) => el.getAttribute(name) ?? '')]
      .map((value) => value.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim());
    const pause = /^(?:пауза|приостановить(?: воспроизведение)?|остановить воспроизведение|pause(?: playback| track)?)$/u;
    const play = /^(?:воспроизвести(?: трек)?|продолжить(?: воспроизведение| слушать)?|играть|слушать(?: трек)?|play(?: track)?|resume(?: playback)?|continue (?:playback|listening))$/u;
    const canPause = labels.some((label) => pause.test(label));
    const canPlay = labels.some((label) => play.test(label));
    if (canPause && canPlay) return undefined;
    if (id === 'PAUSE_BUTTON') return canPlay ? undefined : true;
    if (id === 'PLAY_BUTTON') return canPause ? undefined : false;
    return canPause === canPlay ? undefined : canPause;
  };
  const findToggle = () => {
    const recognised = (el: any) => usable(el) && plays(el) !== undefined;
    // Catalogue, promo and subscription buttons never qualify by label alone.
    const scoped = [...new Set([
      ...matchesInPlayer(logic.toggle, false),
      ...matchesInPlayer(logic.scopedToggle ?? [], false),
    ])].filter(recognised);
    const visible = scoped.filter(onScreen);
    const eligible = visible.length ? visible : scoped;
    if (eligible.length) return eligible.length === 1 ? eligible[0] : null;
    // No recognized player root: non-rooted legacy layouts may still expose a
    // service-specific transport marker, never a generic "Play" label.
    const legacy = matchesInPlayer(logic.unscopedToggle ?? []).filter(recognised);
    return legacy.length === 1 ? legacy[0] : null;
  };
  const pressedOf = (el: any): boolean | undefined => {
    if (!el) return undefined;
    const aria = el.getAttribute('aria-pressed') ?? el.getAttribute('aria-checked');
    if (aria === 'true') return true;
    if (aria === 'false') return false;
    const classes = [...el.classList].join(' ');
    const svg = [...el.querySelectorAll('svg')].map((node: any) => node.getAttribute('class') || '').join(' ');
    const text = labelOf(el);
    if (/^(?:убрать|удалить|выключить|отключить|disable|remove|unlike|unsave)/i.test(text)) return true;
    if (/(?:^|[-_ ])(?:active|pressed|enabled|on)(?:$|[-_ ])/i.test(classes) || /(?:filled|active)/i.test(svg)) return true;
    if (/^(?:добавить|включить|enable|like|save|нравится)/i.test(text)) return false;
    if (/(?:^|[-_ ])(?:outline|off|inactive)(?:$|[-_ ])/i.test(classes)) return false;
    return undefined;
  };
  const modeLabels = (el: any): string[] => ['aria-label', 'title', 'data-tooltip']
    .map((name) => String(el.getAttribute(name) ?? '').normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim())
    .filter(Boolean);
  const controlPressed = (el: any): boolean | undefined => {
    const aria = el.getAttribute('aria-pressed') ?? el.getAttribute('aria-checked');
    if (aria === 'true' || aria === 'false') return aria === 'true';
    const state = el.getAttribute('data-state');
    if (state === 'checked' || state === 'on') return true;
    if (state === 'unchecked' || state === 'off') return false;
    return undefined;
  };
  const repeatOf = (el: any): string | undefined => {
    const id = el.getAttribute('data-test-id');
    if (id === 'REPEAT_BUTTON_NO_REPEAT') return 'off';
    if (id === 'REPEAT_BUTTON_REPEAT_CONTEXT') return 'all';
    if (id === 'REPEAT_BUTTON_REPEAT_ONE') return 'one';
    const explicit = el.getAttribute('data-repeat');
    if (explicit === 'off' || explicit === 'all' || explicit === 'one') return explicit;

    const modes = new Set<string>();
    const labels = modeLabels(el);
    for (const label of labels) {
      if (logic.site === 'yandex') {
        // Yandex's desktop button names the current mode, rather than the next action.
        if (/^(?:повтор трека|повтор одного трека|repeat one track|repeat track)$/u.test(label)) modes.add('one');
        if (/^(?:повтор списка воспроизведения|повтор контекста|повтор очереди|repeat playlist|repeat queue)$/u.test(label)) modes.add('all');
        if (/^(?:повтор выключен|без повтора|repeat off)$/u.test(label)) modes.add('off');
      } else {
        // Spotify names the next action: "Enable repeat one" means repeat-all is active.
        if (/^(?:disable repeat one|turn off repeat one|выключить повтор одного трека)$/u.test(label)) modes.add('one');
        if (/^(?:enable repeat one|turn on repeat one|disable repeat|turn off repeat|включить повтор одного трека|выключить повтор)$/u.test(label)) modes.add('all');
        if (/^(?:enable repeat|turn on repeat|включить повтор)$/u.test(label)) modes.add('off');
      }
    }
    if (modes.size) return modes.size === 1 ? modes.values().next().value : undefined;
    const pressed = controlPressed(el);
    if (pressed === false) return 'off';
    if (logic.site === 'yandex' && pressed === undefined && labels.includes('повтор')) return 'off';
    // A generic pressed state alone cannot distinguish repeating the playlist and the track.
    return undefined;
  };
  const shuffleOf = (el: any): boolean | undefined => {
    const id = el.getAttribute('data-test-id');
    if (id === 'SHUFFLE_BUTTON_ON') return true;
    if (id === 'SHUFFLE_BUTTON_OFF') return false;
    const pressed = controlPressed(el);
    if (pressed !== undefined) return pressed;
    const modes = new Set<boolean>();
    for (const label of modeLabels(el)) {
      if (/^(?:disable shuffle|turn off shuffle|выключить перемешивание|отключить перемешивание|играть по порядку|воспроизводить по порядку)$/u.test(label)) modes.add(true);
      if (/^(?:enable shuffle|turn on shuffle|включить перемешивание|играть в случайном порядке|воспроизводить в случайном порядке)$/u.test(label)) modes.add(false);
    }
    if (modes.size) return modes.size === 1 ? modes.values().next().value : undefined;
    return id === 'SHUFFLE_BUTTON' && logic.site === 'yandex' ? false : undefined;
  };
  const seconds = (value: any): number | undefined => {
    const text = `${value ?? ''}`.trim();
    const match = text.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
    if (!match) return undefined;
    const hours = match[1] ? Number(match[1]) : 0;
    return hours * 3600 + Number(match[2]) * 60 + Number(match[3]);
  };
  const emit = (el: any, fraction: number) => {
    const box = el.getBoundingClientRect();
    const x = Math.round(box.left + Math.max(0, Math.min(1, fraction)) * box.width);
    const y = Math.round(box.top + box.height / 2);
    const send = (type: string, target: any, init: any) => {
      const Ctor = type.startsWith('pointer') ? (window as any).PointerEvent : (window as any).MouseEvent;
      target.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, buttons: 1, view: window, pointerId: 1, isPrimary: true, ...init }));
    };
    for (const type of ['pointerover', 'pointerenter', 'pointermove', 'pointerdown', 'mousedown']) send(type, el, {});
    for (const type of ['pointerup', 'mouseup', 'click']) send(type, el, { buttons: 0 });
    return true;
  };
  const click = (el: any) => {
    const send = (type: string) => {
      const Ctor = type.startsWith('pointer') ? (window as any).PointerEvent : (window as any).MouseEvent;
      const box = el.getBoundingClientRect();
      el.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, composed: true, button: 0, buttons: type === 'pointerdown' || type === 'mousedown' ? 1 : 0,
        clientX: Math.round(box.left + box.width / 2), clientY: Math.round(box.top + box.height / 2), view: window, pointerId: 1, isPrimary: true }));
    };
    send('pointerdown'); send('mousedown'); send('pointerup'); send('mouseup');
    el.click();
    return true;
  };
  const session = (navigator as any).mediaSession;
  const meta = session && session.metadata;
  const media = [...doc.querySelectorAll('audio,video')] as any[];
  // A music app may create Audio() without ever inserting it in the document.
  const detached = typeof (window as any).__lumaWebAudio === 'function' ? (window as any).__lumaWebAudio() : undefined;
  if (typeof HTMLAudioElement === 'function' && detached instanceof HTMLAudioElement && !media.includes(detached)) media.push(detached);
  // The element that is really sounding wins: a page can keep a paused element from an
  // earlier track next to the current one, and reading that one made Luma deaf.
  const playingMedia = media.find((el) => !el.paused) || media.find((el) => el.currentTime > 0) || media[0];
  const state: any = window;
  // Luma's volume is applied to the page's own <audio> elements, so the dock drives the
  // service without touching its media stream; the site's slider stays in sync visually.
  const applyLevel = () => {
    const value = state.__lumaVolume, muted = state.__lumaMuted;
    for (const el of media) {
      if (typeof value === 'number' && Number.isFinite(value) && Math.abs(el.volume - value) > 0.01) {
        try { el.volume = Math.max(0, Math.min(1, value)); } catch { /* element closed */ }
      }
      if (typeof muted === 'boolean' && el.muted !== muted) { try { el.muted = muted; } catch { /* element closed */ } }
    }
  };
  const progress = find(logic.progress);
  const bars = ['like', 'dislike', 'favorite', 'shuffle', 'repeat'].reduce((map: any, name: string) => {
    const el = logic[name] && logic[name].length ? find(logic[name]) : null;
    if (el) map[name] = el;
    return map;
  }, {});

  // Some releases use substring class selectors for thumbs. Never guess which of
  // two overlapping selectors describes a control that changes the user's library.
  if (bars.like && bars.dislike && (bars.like.contains(bars.dislike) || bars.dislike.contains(bars.like))) delete bars.like;

  if (action === 'volume') {
    if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return false;
    state.__lumaVolume = Math.max(0, Math.min(1, ratio));
    state.__lumaMuted = false;
    applyLevel();
    return true;
  }
  if (action === 'mute') {
    if (!playingMedia) return false;
    state.__lumaMuted = !playingMedia.muted;
    applyLevel();
    return true;
  }
  if (action === 'seek') {
    if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return false;
    const fraction = Math.max(0, Math.min(1, ratio));
    if (progress) {
      if (progress.matches('input[type="range"]')) {
        const min = progress.min ? Number(progress.min) : 0;
        const max = progress.max ? Number(progress.max) : 100;
        progress.valueAsNumber = min + fraction * (max - min);
        progress.dispatchEvent(new Event('input', { bubbles: true }));
        progress.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      }
      emit(progress, fraction);
      return true;
    }
    if (playingMedia && Number.isFinite(playingMedia.duration) && playingMedia.duration > 0) {
      playingMedia.currentTime = fraction * playingMedia.duration;
      return true;
    }
    return false;
  }
  if (action === 'play') {
    const button = findToggle();
    return button && plays(button) === false ? click(button) : false;
  }
  if (action === 'pause') {
    const button = findToggle();
    if (button && plays(button) === true) return click(button);
    const active = media.filter((el) => !el.paused && !el.ended);
    for (const el of active) el.pause();
    return active.length > 0;
  }
  if (action === 'toggle' && !findToggle() && playingMedia && !playingMedia.paused && !playingMedia.ended) {
    playingMedia.pause();
    return true;
  }
  if (action) {
    const el = action === 'progress' ? progress : action === 'toggle' ? findToggle()
      : (['like', 'dislike', 'favorite', 'shuffle', 'repeat'].includes(action) ? bars[action] : find(logic[action] || []));
    if (el && (action === 'repeat' ? repeatOf(el) === undefined : action === 'shuffle' && shuffleOf(el) === undefined)) return false;
    if (!el) return false;
    return click(el);
  }

  if (typeof state.__lumaVolume === 'number' || typeof state.__lumaMuted === 'boolean') applyLevel();
  const artwork = (meta && Array.isArray(meta.artwork) ? meta.artwork.slice(0, 4).map((item: any) => (item && item.src) || '') : []) as string[];
  const add = (src: string) => {
    if (!src || artwork.includes(src) || artwork.length >= 6) return;
    artwork.push(src);
  };
  for (const image of all(logic.cover)) {
    add(image.currentSrc || image.src || '');
    if (artwork.length >= 6) break;
    // Some builds paint the cover as a CSS background instead of an <img>.
    for (const node of [image, image.parentElement]) {
      if (!node) continue;
      const painted = `${(getComputedStyle(node) as any).backgroundImage || ''}`;
      const match = /url\((['"]?)([^'")]+)\1\)/u.exec(painted);
      if (match) add(match[2]);
    }
    if (artwork.length >= 6) break;
  }
  const text = (selectors: string[]) => {
    const el = matchesInPlayer(selectors, false).find((node) => (node.textContent || '').trim());
    return el ? `${el.textContent}`.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  };
  const firstTime = (selectors: string[]) => {
    for (const el of matchesInPlayer(selectors, false)) {
      const value = seconds(el.textContent);
      if (value !== undefined) return value;
    }
    return undefined;
  };
  const aria = progress && (progress.getAttribute('aria-valuemax') || progress.getAttribute('aria-valuenow'))
    ? { max: Number(progress.getAttribute('aria-valuemax')), now: Number(progress.getAttribute('aria-valuenow')) } : undefined;
  const fromMedia = playingMedia && Number.isFinite(playingMedia.duration) && playingMedia.duration > 0
    ? { position: playingMedia.currentTime, duration: playingMedia.duration } : undefined;
  const elapsed = firstTime(logic.elapsed);
  const total = firstTime(logic.remaining);
  const fromText = elapsed !== undefined && total !== undefined && total >= elapsed ? { position: elapsed, duration: total } : undefined;
  const fromAria = aria && Number.isFinite(aria.max) && aria.max > 0 && Number.isFinite(aria.now) ? { position: aria.now, duration: aria.max } : undefined;
  const time = fromMedia || fromText || fromAria;
  // The host can only receive numbers, so every control becomes a pressable point.
  const spot = (el: any) => {
    if (!el) return undefined;
    const box = el.getBoundingClientRect();
    return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
  };
  const strip = (el: any) => {
    if (!el) return undefined;
    const box = el.getBoundingClientRect();
    return { left: Math.round(box.left), width: Math.round(box.width), y: Math.round(box.top + box.height / 2) };
  };
  // Three sources, strongest first: an element that is actually playing, the site's own
  // button (its label names the action, so «Пауза» means playing), then the Media Session.
  const toggle = findToggle();
  const labelPlaying = plays(toggle);
  const sessionState = session ? session.playbackState : undefined;
  const activeMedia = media.some((el) => !el.paused && !el.ended);
  const knownMedia = media.some((el) => el.currentTime > 0 && !el.ended);
  const sounding = activeMedia || (labelPlaying ?? sessionState === 'playing');
  const title = (meta && meta.title) || text(logic.title) || '';
  // Only a link belonging to the now-playing title is evidence; the open album, playlist
  // or unrelated track page can stay on screen while the queue changes songs.
  const key = (value: string) => value.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase();
  const links = matchesInPlayer(logic.title, false).flatMap((node) => [node.closest('a[href]'), ...node.querySelectorAll('a[href]')])
    .filter((anchor) => anchor && laidOut(anchor) && key(anchor.textContent ?? '') === key(title))
    .map((anchor) => anchor.href as string);
  const titleLink = [...new Set(links)].length === 1 ? links[0] : undefined;
  const snapshot: any = {
    host: location.host,
    title,
    titleLink,
    artist: (meta && meta.artist) || text(logic.artist) || '',
    artwork: artwork.slice(0, 6),
    playing: sounding,
    mediaSeekable: !!fromMedia,
    mediaTransport: activeMedia,
    playbackKnown: activeMedia || knownMedia || labelPlaying !== undefined || sessionState === 'playing' || sessionState === 'paused',
    position: time ? time.position : undefined,
    duration: time ? time.duration : undefined,
    // The page's own loudness, so Luma's slider starts where the service already is.
    volume: playingMedia && Number.isFinite(playingMedia.volume) ? playingMedia.volume
      : typeof state.__lumaVolume === 'number' ? state.__lumaVolume : undefined,
    muted: playingMedia ? playingMedia.muted === true : undefined,
    controls: {
      toggle: spot(toggle),
      previous: spot(find(logic.previous)),
      next: spot(find(logic.next)),
      progress: strip(progress),
      like: spot(bars.like),
      dislike: spot(bars.dislike),
      favorite: spot(bars.favorite),
      shuffle: spot(bars.shuffle),
      repeat: spot(bars.repeat),
    },
  };
  // The switches exist only when the site renders them; their marks are read from the page.
  for (const name of ['like', 'dislike', 'favorite', 'shuffle']) {
    if (!bars[name]) continue;
    const state = name === 'shuffle' ? shuffleOf(bars[name]) : pressedOf(bars[name]);
    if (state !== undefined) snapshot[name === 'shuffle' ? 'shuffle' : name === 'favorite' ? 'favorite' : name === 'like' ? 'liked' : 'disliked'] = state;
  }
  if (bars.repeat) {
    const mode = repeatOf(bars.repeat);
    if (mode) snapshot.repeat = mode;
  }
  return snapshot;
}

/** The selector table as data, so the page half stays a plain function. */
const logicData = (site: WebSiteId) => JSON.stringify({ ...LOGIC[site], site });

export function webInspectScript(site: WebSiteId) {
  return `(${guestPage.toString()})(null, null, ${logicData(site)})`;
}

/** Presses the site's own control for an action, without needing the pane on screen. */
export function webActionScript(site: WebSiteId, action: string) {
  return `(${guestPage.toString()})(${JSON.stringify(action)}, null, ${logicData(site)})`;
}

/** Sets the page's own loudness or its mute flag, without touching a media stream. */
export function webLevelScript(site: WebSiteId, action: 'volume' | 'mute', ratio?: number) {
  const value = action === 'volume' && typeof ratio === 'number' && Number.isFinite(ratio)
    ? Math.min(1, Math.max(0, ratio)).toFixed(4) : 'null';
  return `(${guestPage.toString()})(${JSON.stringify(action)}, ${value}, ${logicData(site)})`;
}

/** Moves the site's own progress bar to a fraction of the track. */
export function webSeekScript(site: WebSiteId, ratio: number) {
  return `(${guestPage.toString()})('seek', ${Math.min(1, Math.max(0, ratio)).toFixed(4)}, ${logicData(site)})`;
}

export interface WebProbeResult {
  host: string;
  titleLink?: string;
  title: string;
  artist: string;
  artwork: string[];
  playing: boolean;
  playbackKnown?: boolean;
  mediaSeekable?: boolean;
  mediaTransport?: boolean;
  position?: number;
  duration?: number;
  liked?: boolean;
  disliked?: boolean;
  favorite?: boolean;
  shuffle?: boolean;
  repeat?: 'off' | 'one' | 'all';
  volume?: number;
  muted?: boolean;
  controls: WebControls;
}

const bounded = (value: unknown, limit = 300) => typeof value === 'string'
  ? value.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, limit) : '';

const point = (value: unknown): WebPoint | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const data = value as Record<string, unknown>;
  const x = Math.round(Number(data.x)), y = Math.round(Number(data.y));
  return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0 && x < 8192 && y < 8192 ? { x, y } : undefined;
};

const barOf = (value: unknown): WebBar | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const data = value as Record<string, unknown>;
  const left = Math.round(Number(data.left)), width = Math.round(Number(data.width)), y = Math.round(Number(data.y));
  return Number.isFinite(left) && Number.isFinite(width) && Number.isFinite(y) && width >= 24 && left >= 0 && y >= 0 && left + width < 8192
    ? { left, width, y } : undefined;
};

const flag = (value: unknown): boolean | undefined => typeof value === 'boolean' ? value : undefined;
const repeatMode = (value: unknown): 'off' | 'one' | 'all' | undefined =>
  value === 'off' || value === 'one' || value === 'all' ? value : undefined;

/** Sanitises whatever the guest returned; a failed probe is simply no reading. */
export function readWebProbe(value: unknown): WebProbeResult | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const data = value as Record<string, unknown>;
  const host = bounded(data.host, 120);
  if (!host || !/^[\w.-]+\.[a-z]{2,}$/iu.test(host)) return undefined;
  const artwork = Array.isArray(data.artwork)
    ? data.artwork.slice(0, 6).flatMap((item) => bounded(item, 2048) || []).filter((item, index, list) => list.indexOf(item) === index)
    : [];
  const number = (input: unknown) => typeof input === 'number' && Number.isFinite(input) && input >= 0 && input < 86_400 ? input : undefined;
  const position = number(data.position), duration = number(data.duration);
  const controls = (data.controls && typeof data.controls === 'object' ? data.controls : {}) as Record<string, unknown>;
  const pointControl = (name: string) => point(controls[name]);
  return {
    host,
    ...(typeof data.titleLink === 'string' && data.titleLink.length <= 512 ? { titleLink: data.titleLink } : {}),
    title: bounded(data.title, 200),
    artist: bounded(data.artist, 200),
    artwork,
    playing: data.playing === true,
    ...(data.playbackKnown === true ? { playbackKnown: true } : {}),
    ...(data.mediaSeekable === true ? { mediaSeekable: true } : {}),
    ...(data.mediaTransport === true ? { mediaTransport: true } : {}),
    ...(position === undefined ? {} : { position }),
    ...(duration === undefined ? {} : { duration }),
    ...(flag(data.liked) === undefined ? {} : { liked: flag(data.liked) }),
    ...(flag(data.disliked) === undefined ? {} : { disliked: flag(data.disliked) }),
    ...(flag(data.favorite) === undefined ? {} : { favorite: flag(data.favorite) }),
    ...(flag(data.shuffle) === undefined ? {} : { shuffle: flag(data.shuffle) }),
    ...(repeatMode(data.repeat) === undefined ? {} : { repeat: repeatMode(data.repeat) }),
    ...(typeof data.volume === 'number' && Number.isFinite(data.volume) && data.volume >= 0 && data.volume <= 1 ? { volume: data.volume } : {}),
    ...(typeof data.muted === 'boolean' ? { muted: data.muted } : {}),
    controls: {
      ...(pointControl('toggle') ? { toggle: pointControl('toggle') } : {}),
      ...(pointControl('previous') ? { previous: pointControl('previous') } : {}),
      ...(pointControl('next') ? { next: pointControl('next') } : {}),
      ...(barOf(controls.progress) ? { progress: barOf(controls.progress) } : {}),
      ...(pointControl('like') ? { like: pointControl('like') } : {}),
      ...(pointControl('dislike') ? { dislike: pointControl('dislike') } : {}),
      ...(pointControl('favorite') ? { favorite: pointControl('favorite') } : {}),
      ...(pointControl('shuffle') ? { shuffle: pointControl('shuffle') } : {}),
      ...(pointControl('repeat') ? { repeat: pointControl('repeat') } : {}),
    },
  };
}

/**
 * Each site is driven through its own markup. Luma keeps one adapter per service: the
 * selectors of that service's player bar, the switches it renders and the way it reports
 * time. Controls are pressed inside the page (a real click on the site's own button), so
 * a command works whether or not the pane happens to be on screen; coordinates are only
 * used for the one gesture a page refuses to accept from script — a seek on its bar.
 */
import type { WebSiteId } from '../src/shared/web-site.js';

export interface WebPoint { x: number; y: number }
export interface WebBar { left: number; width: number; y: number }

/** Where the site's own switches are, so the host can press them with real input. */
export interface WebControls {
  toggle?: WebPoint;
  previous?: WebPoint;
  next?: WebPoint;
  progress?: WebBar;
  like?: WebPoint;
  dislike?: WebPoint;
  favorite?: WebPoint;
  shuffle?: WebPoint;
  repeat?: WebPoint;
}

interface SiteLogic {
  /** The player bar of the service: everything below is searched here first. */
  roots: string[];
  toggle: string[];
  previous: string[];
  next: string[];
  /** The seekable bar of the player. */
  progress: string[];
  /** Switches of the player bar; a service without one simply omits it. */
  like: string[];
  dislike: string[];
  favorite: string[];
  shuffle: string[];
  repeat: string[];
  /** Text of the player bar, used only when the Media Session is empty. */
  title: string[];
  artist: string[];
  /** Time labels, for the builds whose progress bar is not an <audio> element. */
  elapsed: string[];
  remaining: string[];
  /** Cover images of the player bar. */
  cover: string[];
}

const LABEL = (labels: string) => `button[aria-label="${labels}"], [role="button"][aria-label="${labels}"], button[title="${labels}"], [role="button"][title="${labels}"]`;

/** Я.Музыка: the player bar carries every switch, and its labels are stable in both locales. */
const YANDEX: SiteLogic = {
  roots: ['[class*="PlayerBar"]', '[class*="playerBar"]', '[data-testid="player"]', '[class*="Player__root"]'],
  toggle: [
    '[data-testid="player-play"]', '[data-testid="player-pause"]',
    `${LABEL('Пауза')}, ${LABEL('Воспроизвести')}, ${LABEL('Играть')}, ${LABEL('Pause')}, ${LABEL('Play')}`,
    '[class*="PlayerBar"] [class*="playControl"] button', '[class*="PlayerBar"] button[class*="play"]',
    '[class*="player-controls"] button[class*="play"]', '.player-controls__btn_play', '.de-player__play',
  ],
  previous: [
    '[data-testid="player-prev"]', `${LABEL('Предыдущий трек')}, ${LABEL('Предыдущая')}, ${LABEL('Previous track')}, ${LABEL('Previous')}`,
    '[class*="PlayerBar"] button[class*="prev"]', '[class*="player-controls"] button[class*="prev"]', '.player-controls__btn_prev',
    '[class*="PlayerBar"] [class*="prevControl"] button',
  ],
  next: [
    '[data-testid="player-next"]', `${LABEL('Следующий трек')}, ${LABEL('Следующая')}, ${LABEL('Next track')}, ${LABEL('Next')}`,
    '[class*="PlayerBar"] button[class*="next"]', '[class*="player-controls"] button[class*="next"]', '.player-controls__btn_next',
    '[class*="PlayerBar"] [class*="nextControl"] button',
  ],
  progress: [
    '[data-testid="player-progress"]', '[data-testid="progress-bar"]', '[class*="PlayerBar"] [role="slider"]',
    '[class*="PlayerBarDesktop"] [class*="progress"]', '[class*="PlayerBar"] [class*="progress"]',
    '[class*="PlayerBar"] [class*="slider"]', '[class*="slider"] [class*="progress"]', '[class*="progress__bar"]', '.progress__bar',
  ],
  // «Нравится» and «Не нравится» are the listener's own marks; the plus is the library.
  like: [
    '[data-testid="player-like"]', '[data-testid="player-likes"]', '.player-controls__btn_like',
    `${LABEL('Нравится')}, ${LABEL('Убрать лайк')}, ${LABEL('Мне нравится')}, ${LABEL('Like')}, ${LABEL('Unlike')}`,
    '[class*="PlayerBar"] [class*="like"] button', '[class*="PlayerBar"] button[class*="like"]', '[class*="PlayerBar"] [class*="Like"]',
  ],
  dislike: [
    '[data-testid="player-dislike"]', '.player-controls__btn_dislike',
    `${LABEL('Не нравится')}, ${LABEL('Убрать дизлайк')}, ${LABEL('Dislike')}, ${LABEL('Не рекомендовать')}`,
    '[class*="PlayerBar"] [class*="dislike"] button', '[class*="PlayerBar"] button[class*="dislike"]', '[class*="PlayerBar"] [class*="Dislike"]',
  ],
  favorite: [
    '[data-testid="player-favorite"]', '[data-testid="player-add"]', '.player-controls__btn_favorite',
    `${LABEL('Добавить в мою музыку')}, ${LABEL('Удалить из моей музыки')}, ${LABEL('Добавить трек')}, ${LABEL('Add to my music')}`,
    '[class*="PlayerBar"] [class*="favorite"] button', '[class*="PlayerBar"] button[class*="favorite"]', '[class*="PlayerBar"] [class*="add"] button',
  ],
  shuffle: [
    '[data-testid="player-shuffle"]', `${LABEL('Перемешать')}, ${LABEL('Перемешивание')}, ${LABEL('Shuffle')}`,
    '[class*="PlayerBar"] button[class*="shuffle"]', '[class*="PlayerBar"] [class*="shuffle"] button', '[class*="PlayerBar"] [class*="Shuffle"]',
  ],
  repeat: [
    '[data-testid="player-repeat"]', `${LABEL('Повтор')}, ${LABEL('Повторить')}, ${LABEL('Repeat')}`,
    '[class*="PlayerBar"] button[class*="repeat"]', '[class*="PlayerBar"] [class*="repeat"] button', '[class*="PlayerBar"] [class*="Repeat"]',
  ],
  title: ['[class*="PlayerBarTrack"] [class*="title"]', '[class*="PlayerBar"] [class*="title"]', '[class*="track__title"]', '[class*="Meta"] [class*="title"]'],
  artist: ['[class*="PlayerBarTrack"] [class*="artist"]', '[class*="PlayerBar"] [class*="artist"]', '[class*="track__artists"]', '[class*="Meta"] [class*="artist"]'],
  elapsed: ['[class*="PlayerBar"] [class*="time"] span', '[class*="PlayerBar"] [class*="time"]', '[class*="progress"] [class*="time"] span'],
  remaining: ['[class*="PlayerBar"] [class*="duration"]', '[class*="PlayerBar"] [class*="time"] span:last-child', '[class*="progress"] [class*="duration"]'],
  cover: ['[class*="PlayerBar"] img', '[class*="PlayerBarTrack"] img', '[class*="player"] img[src*="avatars"]', '[class*="PlayerBar"] [class*="cover"] img'],
};

/** Spotify's web player has kept its `data-testid` names for years. */
const SPOTIFY: SiteLogic = {
  roots: ['[data-testid="now-playing-widget"]', '[data-testid="now-playing-bar"]', 'footer'],
  toggle: ['[data-testid="control-button-playpause"]', '[data-testid="control-button-play"]', '[data-testid="control-button-pause"]',
    `${LABEL('Pause')}, ${LABEL('Play')}`, '[data-testid="now-playing-widget"] [data-testid="control-button-playpause"]'],
  previous: ['[data-testid="control-button-skip-back"]', `${LABEL('Previous')}, ${LABEL('Previous track')}`, '[data-testid="now-playing-widget"] [data-testid="control-button-skip-back"]'],
  next: ['[data-testid="control-button-skip-forward"]', `${LABEL('Next')}, ${LABEL('Next track')}`, '[data-testid="now-playing-widget"] [data-testid="control-button-skip-forward"]'],
  progress: ['[data-testid="progress-bar"]', '[data-testid="playback-progressbar"]', '[data-testid="now-playing-widget"] [data-testid="progress-bar"]', '[role="slider"][aria-label*="eek"]'],
  // The heart (or plus) beside the track is the listener's saved mark.
  like: ['[data-testid="add-button"]', '[data-testid="now-playing-widget"] [data-testid="add-button"]', '[data-testid="now-playing-widget"] [aria-checked][aria-label*="Save"]',
    `${LABEL('Save to Your Library')}, ${LABEL('Remove from Your Library')}, ${LABEL('Add to Liked Songs')}, ${LABEL('Remove from Liked Songs')}`],
  dislike: [],
  favorite: [],
  shuffle: ['[data-testid="control-button-shuffle"]', `${LABEL('Enable shuffle')}, ${LABEL('Disable shuffle')}`],
  repeat: ['[data-testid="control-button-repeat"]', `${LABEL('Enable repeat')}, ${LABEL('Disable repeat')}, ${LABEL('Enable repeat one')}, ${LABEL('Disable repeat one')}`],
  title: ['[data-testid="context-item-info-title"]', '[data-testid="now-playing-widget"] [data-testid="context-item-link"]', '[data-testid="nowplaying-track-link"]'],
  artist: ['[data-testid="context-item-info-artist"]', '[data-testid="now-playing-widget"] [data-testid="context-item-info-subtitles"]'],
  elapsed: ['[data-testid="playback-position"]'],
  remaining: ['[data-testid="playback-duration"]'],
  cover: ['[data-testid="now-playing-widget"] img', '[data-testid="cover-art-image"]', 'img[src*="i.scdn.co"]'],
};

const LOGIC: Record<WebSiteId, SiteLogic> = { yandex: YANDEX, spotify: SPOTIFY };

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
  const usable = (el: any) => !!el && !el.disabled && el.getAttribute('aria-disabled') !== 'true' && !el.closest('[inert]');
  const find = (selectors: string[]) => all(selectors).find((el) => laidOut(el) && usable(el)) || null;
  const labelOf = (el: any) => `${(el && (el.getAttribute('aria-label') || el.getAttribute('title'))) || ''}`.toLowerCase();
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
  const repeatOf = (el: any): string | undefined => {
    if (!el) return undefined;
    const text = `${labelOf(el)} ${(el.getAttribute('data-tooltip') || '')} ${(el.textContent || '')}`.toLowerCase();
    if (/(?:один трек|один|one|single)/i.test(text)) return 'one';
    const state = pressedOf(el);
    if (state === false) return 'off';
    return state === true ? 'all' : undefined;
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
  // The element that is really sounding wins: a page can keep a paused element from an
  // earlier track next to the current one, and reading that one made Luma deaf.
  const playingMedia = media.find((el) => !el.paused) || media.find((el) => el.currentTime > 0) || media[0];
  const state: any = window;
  // Luma's volume is applied to the page's own <audio> elements, so the dock drives the
  // service without touching its media stream; the site's slider stays in sync visually.
  const applyLevel = () => {
    const value = state.__lumaVolume, muted = state.__lumaMuted === true;
    for (const el of media) {
      if (typeof value === 'number' && Number.isFinite(value) && Math.abs(el.volume - value) > 0.01) {
        try { el.volume = Math.max(0, Math.min(1, value)); } catch { /* element closed */ }
      }
      if (el.muted !== muted) { try { el.muted = muted; } catch { /* element closed */ } }
    }
  };
  const progress = find(logic.progress);
  const bars = ['like', 'dislike', 'favorite', 'shuffle', 'repeat'].reduce((map: any, name: string) => {
    const el = logic[name] && logic[name].length ? find(logic[name]) : null;
    if (el) map[name] = el;
    return map;
  }, {});

  if (action === 'volume') {
    if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return false;
    state.__lumaVolume = Math.max(0, Math.min(1, ratio));
    state.__lumaMuted = false;
    applyLevel();
    return true;
  }
  if (action === 'mute') {
    state.__lumaMuted = state.__lumaMuted !== true;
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
  if (action) {
    const el = action === 'progress' ? progress : (bars[action] || find(logic[action] || []));
    if (!el) return false;
    return click(el);
  }

  if (typeof state.__lumaVolume === 'number' || state.__lumaMuted === true) applyLevel();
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
    const el = all(selectors).find((node) => (node.textContent || '').trim());
    return el ? `${el.textContent}`.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  };
  const firstTime = (selectors: string[]) => {
    for (const el of all(selectors)) {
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
  const toggle = find(logic.toggle);
  const toggleLabel = labelOf(toggle);
  const labelPlaying = /^(?:пауза|приостановить|pause)/iu.test(toggleLabel) ? true
    : /^(?:воспроизвести|продолжить|играть|play|resume)/iu.test(toggleLabel) ? false : undefined;
  const sessionState = session ? session.playbackState : undefined;
  const sounding = media.some((el) => !el.paused) ? true : (labelPlaying ?? sessionState === 'playing');
  const snapshot: any = {
    host: location.host,
    href: location.href.slice(0, 2048),
    title: (meta && meta.title) || text(logic.title) || '',
    artist: (meta && meta.artist) || text(logic.artist) || '',
    artwork: artwork.slice(0, 6),
    playing: sounding,
    position: time ? time.position : undefined,
    duration: time ? time.duration : undefined,
    // The page's own loudness, so Luma's slider starts where the service already is.
    volume: playingMedia && Number.isFinite(playingMedia.volume) ? playingMedia.volume
      : typeof state.__lumaVolume === 'number' ? state.__lumaVolume : undefined,
    muted: playingMedia ? playingMedia.muted === true : state.__lumaMuted === true,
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
    const state = pressedOf(bars[name]);
    if (state !== undefined) snapshot[name === 'shuffle' ? 'shuffle' : name === 'favorite' ? 'favorite' : name === 'like' ? 'liked' : 'disliked'] = state;
  }
  if (bars.repeat) {
    const mode = repeatOf(bars.repeat);
    if (mode) snapshot.repeat = mode;
  }
  return snapshot;
}

/** The selector table as data, so the page half stays a plain function. */
const logicData = (site: WebSiteId) => JSON.stringify(LOGIC[site]);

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
  href: string;
  title: string;
  artist: string;
  artwork: string[];
  playing: boolean;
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
    href: bounded(data.href, 2048),
    title: bounded(data.title, 200),
    artist: bounded(data.artist, 200),
    artwork,
    playing: data.playing === true,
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

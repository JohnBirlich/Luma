/**
 * Each site is driven through its own markup: Luma looks at the transport controls the
 * page renders, presses them with real input events and reads the page's own player bar.
 * The Media Session values are still the first choice for text, because both services
 * publish them for the system media keys.
 */
import type { WebSiteId } from '../src/shared/web-site.js';

export interface WebPoint { x: number; y: number }
export interface WebBar { left: number; width: number; y: number }
export interface WebControls {
  toggle?: WebPoint;
  previous?: WebPoint;
  next?: WebPoint;
  progress?: WebBar;
}

interface SiteLogic {
  /** Buttons of the site's own player, in DOM order of preference. */
  toggle: string[];
  previous: string[];
  next: string[];
  /** The seekable bar of the player. */
  progress: string[];
  /** Text nodes of the player bar, used only when the Media Session is empty. */
  title: string[];
  artist: string[];
}

const LABEL = (labels: string) => `button[aria-label="${labels}"], [role="button"][aria-label="${labels}"], button[title="${labels}"], [role="button"][title="${labels}"]`;

/** Я.Музыка keeps its transport in the player bar; the labels are stable in both locales. */
const YANDEX: SiteLogic = {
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
    '[class*="slider"] [class*="progress"]', '[class*="progress__bar"]', '.progress__bar',
  ],
  title: ['[class*="PlayerBarTrack"] [class*="title"]', '[class*="PlayerBar"] [class*="title"]', '[class*="track__title"]', '[class*="Meta"] [class*="title"]'],
  artist: ['[class*="PlayerBarTrack"] [class*="artist"]', '[class*="PlayerBar"] [class*="artist"]', '[class*="track__artists"]', '[class*="Meta"] [class*="artist"]'],
};

/** Spotify's web player has kept its `data-testid` names for years. */
const SPOTIFY: SiteLogic = {
  toggle: ['[data-testid="control-button-playpause"]', '[data-testid="control-button-play"]', '[data-testid="control-button-pause"]',
    `${LABEL('Pause')}, ${LABEL('Play')}`, '[data-testid="now-playing-widget"] [data-testid="control-button-playpause"]'],
  previous: ['[data-testid="control-button-skip-back"]', `${LABEL('Previous')}, ${LABEL('Previous track')}`, '[data-testid="now-playing-widget"] [data-testid="control-button-skip-back"]'],
  next: ['[data-testid="control-button-skip-forward"]', `${LABEL('Next')}, ${LABEL('Next track')}`, '[data-testid="now-playing-widget"] [data-testid="control-button-skip-forward"]'],
  progress: ['[data-testid="progress-bar"]', '[data-testid="playback-progressbar"]', '[data-testid="now-playing-widget"] [data-testid="progress-bar"]', '[role="slider"][aria-label*="eek"]'],
  title: ['[data-testid="context-item-info-title"]', '[data-testid="now-playing-widget"] [data-testid="context-item-link"]', '[data-testid="nowplaying-track-link"]'],
  artist: ['[data-testid="context-item-info-artist"]', '[data-testid="now-playing-widget"] [data-testid="context-item-info-subtitles"]'],
};

const LOGIC: Record<WebSiteId, SiteLogic> = { yandex: YANDEX, spotify: SPOTIFY };

const list = (selectors: string[]) => `[${selectors.map((selector) => JSON.stringify(selector)).join(',')}]`;

function logicSource(logic: SiteLogic) {
  return `{
    toggle: ${list(logic.toggle)},
    previous: ${list(logic.previous)},
    next: ${list(logic.next)},
    progress: ${list(logic.progress)},
    title: ${list(logic.title)},
    artist: ${list(logic.artist)},
  }`;
}

/**
 * Runs in the guest page and returns the state *and* where its own controls are, so the
 * main process can press them with real input. Only geometry and short text are read.
 */
export function webInspectScript(site: WebSiteId) {
  return `(() => {
  const logic = ${logicSource(LOGIC[site])};
  const shown = (el) => {
    if (!el) return false;
    const box = el.getBoundingClientRect();
    if (box.width < 6 || box.height < 6) return false;
    if (box.bottom <= 0 || box.right <= 0 || box.top >= innerHeight || box.left >= innerWidth) return false;
    const style = getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity || 1) > .05 && !el.closest('[inert], [aria-hidden="true"]');
  };
  const pick = (list, filter) => list.find((selector) => [...document.querySelectorAll(selector)].some((el) => shown(el) && (!filter || filter(el))));
  const point = (selector, filter) => {
    if (!selector) return undefined;
    const el = [...document.querySelectorAll(selector)].find((node) => shown(node) && (!filter || filter(node)));
    if (!el) return undefined;
    const box = el.getBoundingClientRect();
    return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
  };
  const bar = (selector) => {
    if (!selector) return undefined;
    const el = [...document.querySelectorAll(selector)].find(shown);
    if (!el) return undefined;
    const box = el.getBoundingClientRect();
    return { left: Math.round(box.left), width: Math.round(box.width), y: Math.round(box.top + box.height / 2) };
  };
  const text = (selector) => {
    const el = selector ? [...document.querySelectorAll(selector)].find((node) => (node.textContent || '').trim()) : undefined;
    return el ? (el.textContent || '').trim().slice(0, 200) : '';
  };
  // "Пауза" in the label means the track is playing; the visible label wins over the icon.
  const labelOf = (el) => ((el.getAttribute('aria-label') || el.getAttribute('title') || '') + '').toLowerCase();
  const toggleSelector = pick(logic.toggle);
  const toggleLabel = toggleSelector ? labelOf([...document.querySelectorAll(toggleSelector)].find(shown) || { getAttribute: () => '' }) : '';
  const session = navigator.mediaSession;
  const meta = session && session.metadata;
  const media = [...document.querySelectorAll('audio,video')];
  const playingMedia = media.find((el) => el.currentTime > 0 || !el.paused) || media[0];
  const artwork = meta && Array.isArray(meta.artwork) ? meta.artwork.slice(0, 4).map((item) => (item && item.src) || '') : [];
  const progress = pick(logic.progress);
  // «Поделиться» needs the page of this track, not the page of its playlist: the anchor
  // the site itself puts on the now-playing title wins, then any visible track link.
  const linkOf = () => {
    const selector = pick(logic.title);
    const titleEl = selector ? [...document.querySelectorAll(selector)].find(shown) : undefined;
    const anchor = titleEl && titleEl.closest('a[href]');
    const track = anchor || [...document.querySelectorAll('a[href*="/track/"]')].find(shown);
    return ((track && track.href) || location.href).slice(0, 2048);
  };
  return {
    host: location.host,
    href: linkOf(),
    title: (meta && meta.title) || text(pick(logic.title)) || '',
    artist: (meta && meta.artist) || text(pick(logic.artist)) || '',
    artwork,
    playing: media.length ? !playingMedia.paused : (session ? session.playbackState === 'playing' : /пауза|pause/.test(toggleLabel)),
    position: playingMedia && Number.isFinite(playingMedia.currentTime) ? playingMedia.currentTime : undefined,
    duration: playingMedia && Number.isFinite(playingMedia.duration) ? playingMedia.duration : undefined,
    controls: {
      toggle: point(toggleSelector, (el) => !el.disabled && el.getAttribute('aria-disabled') !== 'true'),
      previous: point(pick(logic.previous), (el) => !el.disabled),
      next: point(pick(logic.next), (el) => !el.disabled),
      progress: bar(progress),
    },
  };
})()`;
}

/** Used when a site exposes no seekable bar: the page's own <audio> element is enough. */
export const webSeekScript = (ratio: number) => `(() => {
  const media = [...document.querySelectorAll('audio,video')].filter((el) => Number.isFinite(el.duration) && el.duration > 0);
  const el = media.find((item) => !item.paused) || media[0];
  if (!el) return false;
  el.currentTime = ${Math.min(1, Math.max(0, ratio)).toFixed(4)} * el.duration;
  return true;
})()`;

export interface WebProbeResult {
  host: string;
  href: string;
  title: string;
  artist: string;
  artwork: string[];
  playing: boolean;
  position?: number;
  duration?: number;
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

/** Sanitises whatever the guest returned; a failed probe is simply no reading. */
export function readWebProbe(value: unknown): WebProbeResult | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const data = value as Record<string, unknown>;
  const host = bounded(data.host, 120);
  if (!host || !/^[\w.-]+\.[a-z]{2,}$/iu.test(host)) return undefined;
  const artwork = Array.isArray(data.artwork) ? data.artwork.slice(0, 4).flatMap((item) => bounded(item, 2048) || []) : [];
  const number = (input: unknown) => typeof input === 'number' && Number.isFinite(input) && input >= 0 && input < 86_400 ? input : undefined;
  const position = number(data.position), duration = number(data.duration);
  const controls = (data.controls && typeof data.controls === 'object' ? data.controls : {}) as Record<string, unknown>;
  return {
    host,
    href: bounded(data.href, 2048),
    title: bounded(data.title, 200),
    artist: bounded(data.artist, 200),
    artwork,
    playing: data.playing === true,
    ...(position === undefined ? {} : { position }),
    ...(duration === undefined ? {} : { duration }),
    controls: {
      ...(point(controls.toggle) ? { toggle: point(controls.toggle) } : {}),
      ...(point(controls.previous) ? { previous: point(controls.previous) } : {}),
      ...(point(controls.next) ? { next: point(controls.next) } : {}),
      ...(barOf(controls.progress) ? { progress: barOf(controls.progress) } : {}),
    },
  };
}

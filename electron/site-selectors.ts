
/**
 * Where each service keeps its player bar.
 *
 * These tables are the only place where a site's markup is described: a DOM change is an
 * edit here, not a hunt through the injected script. Every selector is a comma list, the
 * first match that is on screen and not disabled wins, and a missing entry means the
 * service does not render that control at all (Spotify has no dislike, for example).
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

export interface SiteLogic {
  /** The player bar of the service: everything below is searched here first. */
  roots: string[];
  toggle: string[];
  /** Specific bar roots outrank loosely named player wrappers for transport. */
  transportRoots?: string[];
  /** Generic labels that are safe only inside a recognized player bar. */
  scopedToggle?: string[];
  /** Stable service-specific transport markers for layouts without a recognized root. */
  unscopedToggle?: string[];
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
  /** Exact card slots rendered together for the current track in each responsive layout. */
  trackCard?: { layouts: { root: string; cover: string }[]; title: string; version: string; artist: string };
  /** Cover containers of the *current* player, never images from the catalogue. */
  cover: string[];
}

const LABEL = (labels: string) => `button[aria-label="${labels}"], [role="button"][aria-label="${labels}"], button[title="${labels}"], [role="button"][title="${labels}"]`;

/** Я.Музыка: the player bar carries every switch, and its labels are stable in both locales. */
const YANDEX: SiteLogic = {
  roots: ['[data-test-id="PLAYERBAR_DESKTOP"]', '[data-test-id="MOBILE_FULLSCREEN_PLAYER_MODAL"]', '[data-test-id="MOBILE_PLAYERBAR"]', 'section[aria-labelledby="player-region"]', '[data-test-id="VIBE_PLAYERBAR"]', '[class*="PlayerBar"]', '[class*="playerBar"]', '[data-testid="player"]', '[class*="Player__root"]'],
  transportRoots: ['[data-test-id="PLAYERBAR_DESKTOP"]', '[data-test-id="MOBILE_FULLSCREEN_PLAYER_MODAL"]',
    '[data-test-id="MOBILE_PLAYERBAR"]', '[data-test-id="VIBE_PLAYERBAR"]', 'section[aria-labelledby="player-region"]'],
  toggle: [
    '[data-testid="player-play"]', '[data-testid="player-pause"]',
    '[data-test-id="PLAY_BUTTON"]', '[data-test-id="PAUSE_BUTTON"]', '[data-test-id="PLAYER_PLAY_BUTTON"]', '[data-test-id="PLAYER_PAUSE_BUTTON"]', 'button[class*="sonataPlayButton"]',
    `${LABEL('Пауза')}, ${LABEL('Воспроизвести')}, ${LABEL('Играть')}, ${LABEL('Pause')}, ${LABEL('Play')}`,
    '[class*="PlayerBar"] [class*="playControl"] button', '[class*="PlayerBar"] button[class*="play"]',
    '[class*="player-controls"] button[class*="play"]', '.player-controls__btn_play', '.de-player__play',
  ],
  scopedToggle: ['button[aria-label], [role="button"][aria-label], button[title], [role="button"][title]',
    'button[aria-labelledby], [role="button"][aria-labelledby], button[data-tooltip], [role="button"][data-tooltip]',
    'button[data-tooltip-content], [role="button"][data-tooltip-content]'],
  unscopedToggle: ['[data-testid="player-play"], [data-testid="player-pause"], .player-controls__btn_play, .de-player__play'],
  previous: [
    '[data-testid="player-prev"]', '[data-test-id="PREVIOUS_TRACK_BUTTON"]', `${LABEL('Предыдущий трек')}, ${LABEL('Предыдущая песня')}, ${LABEL('Предыдущая')}, ${LABEL('Previous track')}, ${LABEL('Previous')}`,
    '[class*="PlayerBar"] button[class*="prev"]', '[class*="player-controls"] button[class*="prev"]', '.player-controls__btn_prev',
    '[class*="PlayerBar"] [class*="prevControl"] button',
  ],
  next: [
    '[data-testid="player-next"]', '[data-test-id="NEXT_TRACK_BUTTON"]', `${LABEL('Следующий трек')}, ${LABEL('Следующая песня')}, ${LABEL('Следующая')}, ${LABEL('Next track')}, ${LABEL('Next')}`,
    '[class*="PlayerBar"] button[class*="next"]', '[class*="player-controls"] button[class*="next"]', '.player-controls__btn_next',
    '[class*="PlayerBar"] [class*="nextControl"] button',
  ],
  progress: [
    'input[type="range"]:is([data-test-id="TIMECODE_SLIDER"], [data-test-id="VIBE_PLAYERBAR_TIMECODE_SLIDER"])',
    '[data-test-id="TIMECODE_SLIDER"] input[type="range"]', '[data-test-id="TIMECODE_SLIDER"] [role="slider"]', '[role="slider"][data-test-id="TIMECODE_SLIDER"]', '[data-test-id="VIBE_PLAYERBAR_TIMECODE_SLIDER"]', '[role="slider"][aria-label="Управление таймкодом"]', '[data-testid="player-progress"]', '[data-testid="progress-bar"]', '[class*="PlayerBar"] [role="slider"]',
    '[class*="PlayerBarDesktop"] [class*="progress"]', '[class*="PlayerBar"] [class*="progress"]',
    '[class*="PlayerBar"] [class*="slider"]', '[class*="slider"] [class*="progress"]', '[class*="progress__bar"]', '.progress__bar',
  ],
  // «Нравится» and «Не нравится» are the listener's own marks; the plus is the library.
  like: [
    'button[data-test-id="LIKE_BUTTON"]', 'button[data-test-id="LIKE_BUTTON_ACTIVE"]', 'button[data-test-id="TRACK_LIKE_BUTTON"]',
    'button[aria-label="Снять лайк"]', 'button[aria-label="Поставить лайк"]',
    '[data-testid="player-like"]', '[data-testid="player-likes"]', '.player-controls__btn_like',
    `${LABEL('Нравится')}, ${LABEL('Убрать лайк')}, ${LABEL('Мне нравится')}, ${LABEL('Like')}, ${LABEL('Unlike')}`,
    '[class*="PlayerBar"] [class*="like"] button', '[class*="PlayerBar"] button[class*="like"]', '[class*="PlayerBar"] [class*="Like"]',
  ],
  dislike: [
    'button[data-test-id="DISLIKE_BUTTON"]', 'button[data-test-id="DISLIKE_BUTTON_ACTIVE"]', 'button[data-test-id="TRACK_DISLIKE_BUTTON"]',
    'button[aria-label="Снять дизлайк"]', 'button[aria-label="Поставить дизлайк"]',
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
    '[data-testid="player-shuffle"]', '[data-test-id="SHUFFLE_BUTTON"]', '[data-test-id="SHUFFLE_BUTTON_ON"]', '[data-test-id="SHUFFLE_BUTTON_OFF"]', `${LABEL('Перемешать')}, ${LABEL('Перемешивание')}, ${LABEL('В случайном порядке')}, ${LABEL('Shuffle')}, ${LABEL('Включить перемешивание')}, ${LABEL('Выключить перемешивание')}, ${LABEL('Играть по порядку')}`,
    '[class*="PlayerBar"] button[class*="shuffle"]', '[class*="PlayerBar"] [class*="shuffle"] button', '[class*="PlayerBar"] [class*="Shuffle"]',
  ],
  repeat: [
    '[data-testid="player-repeat"]', '[data-test-id="REPEAT_BUTTON_NO_REPEAT"]',
    '[data-test-id="REPEAT_BUTTON_REPEAT_CONTEXT"]', '[data-test-id="REPEAT_BUTTON_REPEAT_ONE"]', `${LABEL('Повтор')}, ${LABEL('Повторить')}, ${LABEL('Repeat')}, ${LABEL('Повтор списка воспроизведения')}, ${LABEL('Повтор трека')}`,
    '[class*="PlayerBar"] button[class*="repeat"]', '[class*="PlayerBar"] [class*="repeat"] button', '[class*="PlayerBar"] [class*="Repeat"]',
  ],
  title: ['[data-test-id="TRACK_TITLE"]', 'a[href^="/album/"][href*="/track/"][aria-label^="Трек "]', '[class*="PlayerBarTrack"] [class*="title"]', '[class*="PlayerBar"] [class*="title"]', '[class*="track__title"]', '[class*="Meta"] [class*="title"]'],
  artist: ['[class*="artists"]', 'a[href^="/artist/"][aria-label^="Артист "]', '[class*="PlayerBarTrack"] [class*="artist"]', '[class*="PlayerBar"] [class*="artist"]', '[class*="track__artists"]', '[class*="Meta"] [class*="artist"]'],
  elapsed: ['[data-test-id="TIMECODE_TIME_START"]', '[class*="PlayerBar"] [class*="time"] span', '[class*="PlayerBar"] [class*="time"]', '[class*="progress"] [class*="time"] span'],
  remaining: ['[data-test-id="TIMECODE_TIME_END"]', '[class*="PlayerBar"] [class*="duration"]', '[class*="PlayerBar"] [class*="time"] span:last-child', '[class*="progress"] [class*="duration"]'],
  trackCard: {
    layouts: [
      {
        root: '[data-test-id="PLAYERBAR_DESKTOP"], section[class*="PlayerBarDesktopWithBackgroundProgressBar_root__"]',
        cover: ':is([data-test-id="PLAYERBAR_DESKTOP_COVER_CONTAINER"], [class*="PlayerBarDesktopWithBackgroundProgressBar_coverContainer__"])',
      },
      {
        root: '[data-test-id="MOBILE_PLAYERBAR"], section[class*="PlayerBarMobile_root__"]',
        cover: '[class*="PlayerBarMobile_coverContainer__"]',
      },
    ],
    title: '[data-test-id="TRACK_TITLE"], a[class*="Meta_albumLink__"][href^="/album/"][href*="/track/"]',
    version: '[data-test-id="TRACK_VERSION"], [class*="Meta_version__"]',
    artist: 'a[href^="/artist/"]',
  },
  cover: ['[data-test-id="PLAYERBAR_DESKTOP_COVER_CONTAINER"]',
    '[class*="PlayerBarDesktopWithBackgroundProgressBar_cover"]', '[class*="PlayerBarMobile_cover"]',
    '[class*="PlayerBarTrack"] [class*="cover" i]', '[class*="PlayerBar"] img[class*="cover" i]'],
};

/** Spotify's web player has kept its `data-testid` names for years. */
const SPOTIFY: SiteLogic = {
  roots: ['[data-testid="now-playing-widget"]', '[data-testid="now-playing-bar"]', 'footer'],
  toggle: ['[data-testid="control-button-playpause"]', '[data-testid="control-button-play"]', '[data-testid="control-button-pause"]',
    `${LABEL('Pause')}, ${LABEL('Play')}`, '[data-testid="now-playing-widget"] [data-testid="control-button-playpause"]'],
  unscopedToggle: ['[data-testid="control-button-playpause"], [data-testid="control-button-play"], [data-testid="control-button-pause"]'],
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
  cover: ['[data-testid="now-playing-widget"] [data-testid="cover-art-image"], [data-testid="now-playing-widget"] [data-testid="cover-art-link"]',
    '[data-testid="now-playing-bar"] [data-testid="cover-art-image"], [data-testid="now-playing-bar"] [data-testid="cover-art-link"]',
    '[data-testid="now-playing-widget"] img[src*="i.scdn.co"]'],
};


const YOUTUBE: SiteLogic = {
  roots: ['ytmusic-player-bar'],
  toggle: ['#play-pause-button'], previous: ['.previous-button'], next: ['.next-button'],
  progress: ['#progress-bar'], like: ['ytmusic-like-button-renderer #like-button button', 'ytmusic-like-button-renderer #like-button:not(:has(button))', 'ytmusic-like-button-renderer button[aria-label^="Like " i]', 'ytmusic-like-button-renderer button[aria-label^="Нравится" i]', '#like-button-renderer button[aria-pressed]:not([aria-label*="islike"]):not([aria-label*="Не нравится"])', 'ytmusic-like-button-renderer #button-shape-like button', 'ytmusic-like-button-renderer #like-button-renderer button', 'ytmusic-like-button-renderer #like-button-renderer:not(:has(button))'],
  dislike: [], favorite: [], shuffle: ['.shuffle', '#shuffle', '#shuffle-button'], repeat: ['.repeat', '#repeat', '#repeat-button'],
  title: ['.content-info-wrapper .title', '.middle-controls .title', '.content-info-wrapper yt-formatted-string.title', '.content-info-wrapper .title a'],
  artist: ['.byline a:first-child'], cover: ['img.image', '.thumbnail-image-wrapper img'],
  elapsed: [], remaining: [],
};

const SOUNDCLOUD: SiteLogic = {
  roots: ['.playControls', '.playControls__inner', '.playControls__elements'],
  toggle: ['.playControl'], previous: ['.skipControl__previous'], next: ['.skipControl__next'],
  progress: ['.playbackTimeline__progressWrapper', '.playbackTimeline__progressBackground', '.playbackTimeline [role=slider]'],
  like: ['.playbackSoundBadge__like', '.playbackSoundBadge .sc-button-like', 'button.playbackSoundBadge__like', '.playbackSoundBadge button[aria-label*="Like"]'], dislike: [], favorite: [],
  shuffle: ['button.shuffleControl'], repeat: ['button.repeatControl'],
  title: ['.playbackSoundBadge__titleLink span[aria-hidden="true"]', '.playbackSoundBadge__titleLink'],
  artist: ['.playbackSoundBadge__lightLink'], cover: ['.playbackSoundBadge__avatar .sc-artwork'],
  elapsed: ['.playbackTimeline__timePassed span[aria-hidden="true"]', '.playbackTimeline__timePassed'],
  remaining: ['.playbackTimeline__duration span[aria-hidden="true"]', '.playbackTimeline__duration'],
};

const APPLE: SiteLogic = {
  roots: ['.web-chrome-playback', '.web-chrome-playback-lcd__container', '.chrome-player', '.web-chrome-playback-lcd', '.web-chrome-playback-controls', '.web-chrome', 'amp-chrome-player'],
  toggle: ['.playback-play__play', '.playback-play__pause', 'button[data-testid="play-pause"]'],
  previous: ['.skip.previous .skip__button', '.playback-play__previous', 'button[data-testid="previous"]'],
  next: ['.skip.next .skip__button', '.playback-play__next', 'button[data-testid="next"]'],
  progress: ['.web-chrome-playback-lcd input[type=range]', '.player-lcd [role=slider]', '.web-chrome-playback-lcd [role=slider]', '.player-lcd input[type="range"]', '.web-chrome-playback-lcd__scrubber input[type="range"]'],
  like: ['.web-chrome-playback-lcd button[aria-label*="избран" i]', '.web-chrome-playback-lcd button[aria-label*="favorite" i]', 'button[data-testid="favorite"]', '.player-lcd button[aria-label="Add to Favorites"]', '.player-lcd button[aria-label="Remove from Favorites"]', '.player-lcd button[aria-label="Favorite"]', '.player-lcd button[aria-label="Undo Favorite"]', '.player-lcd button[aria-label*="избранно"]', 'button[data-testid="favorite-button"]', '.web-chrome-playback-lcd button[aria-label="Favorite"]', '.web-chrome-playback-lcd button[aria-label="Undo Favorite"]'],
  dislike: [], favorite: [], shuffle: ['button[aria-label*="перемеш" i]', 'button[aria-label*="случайном"]', '.shuffle__button', 'button.shuffle', '.shuffle button', 'button[aria-label*="Shuffle"]', '.playback-play__shuffle', 'button[data-testid="shuffle"]'],
  repeat: ['button[aria-label*="повтор" i]', '.repeat__button', 'button.repeat', '.repeat button', 'button[aria-label*="Repeat"]', '.playback-play__repeat', 'button[data-testid="repeat"]'],
  title: ['.web-chrome-playback-lcd [data-testid=song-name]', '.web-chrome-playback-lcd__song-name-scroll-inner a', '.player-lcd [data-testid="song-name"]', '.player-lcd__song-name-scroll-inner a', '.player-lcd__song-name', '.player-lcd__song-name-scroll-inner', '.web-chrome-playback-lcd__song-name', '.web-chrome-playback-lcd__song-name-scroll-inner'],
  artist: ['.player-lcd__sub-copy a:first-child', '.web-chrome-playback-lcd__sub-copy a:first-child'], cover: ['.player-lcd img', '.web-chrome-playback-lcd img'],
  elapsed: [], remaining: [],
};

export const LOGIC: Record<WebSiteId, SiteLogic> = {
  yandex: YANDEX, spotify: SPOTIFY, youtube: YOUTUBE, soundcloud: SOUNDCLOUD, apple: APPLE,
};

/** Read-only view for tests and diagnostics. */
export function siteSelectors(site: WebSiteId): Readonly<SiteLogic> {
  return LOGIC[site];
}

import type { UiLanguage } from './ui-language.js';

export const THEMES = {
  amber: { name: 'Стандартная', accent: '#f2bd86', chrome: '#101116', side: '#111218', panel: '#15161e', raised: '#1d1e27', glow: '#1a1a24', stage: '#14151c' },
  ocean: { name: 'Океан', accent: '#8ecffc', chrome: '#101620', side: '#121a27', panel: '#162233', raised: '#1c2c41', glow: '#22354d', stage: '#121c2a' },
  violet: { name: 'Сирень', accent: '#ceb1fb', chrome: '#17111f', side: '#1a1424', panel: '#221a30', raised: '#2f233f', glow: '#362744', stage: '#1e172a' },
  pine: { name: 'Хвоя', accent: '#a4dfb4', chrome: '#111a17', side: '#131f1b', panel: '#182823', raised: '#20352e', glow: '#274237', stage: '#16241f' },
  newyear: { name: 'Новый год', accent: '#ffda91', chrome: '#0b152d', side: '#102242', panel: '#142b4b', raised: '#213c60', glow: '#285679', stage: '#101f3c' },
  forest: { name: 'Лесная', accent: '#efc68b', chrome: '#0e1917', side: '#122621', panel: '#18332a', raised: '#274439', glow: '#335541', stage: '#11251f' },
  galaxy: { name: 'Галактика', accent: '#76eaff', chrome: '#090920', side: '#10102b', panel: '#181735', raised: '#29254b', glow: '#43296a', stage: '#100e28' },
  macos: { name: 'MacOS', accent: '#2058c4', chrome: '#ecf5ff', side: '#dfeaff', panel: '#f4f9ff', raised: '#e9f1ff', glow: '#c9dbff', stage: '#e0edff' },
} as const;

export const ACCENTS = [
  { name: 'Янтарь', color: '#f2bd86' }, { name: 'Мята', color: '#86dab9' },
  { name: 'Лёд', color: '#8ecffc' }, { name: 'Сирень', color: '#ceb1fb' },
  { name: 'Роза', color: '#f7aabf' }, { name: 'Серебро', color: '#c5cddd' },
] as const;

export const HERO_STYLES = ['cover', 'blur', 'vinyl', 'center'] as const;
export const BACKGROUND_EFFECTS = ['off', 'track-art', 'tunnel', 'aurora', 'waves', 'stars', 'spectrum', 'columns', 'orbits', 'prism', 'pulse', 'nebula', 'horizon', 'kaleidoscope', 'rain', 'fireworks', 'solar', 'meteors', 'notes', 'liquid', 'mix-flow'] as const;
/**
 * One label per background effect, shared by the player's «Эффекты» list and the
 * desktop widget's «Фон», so both pickers offer exactly the same scenes.
 */
export const EFFECT_LABELS = {
  off: 'Без эффекта', 'track-art': 'Обложка трека', tunnel: 'Тоннель', aurora: 'Сияние', waves: 'Волны', stars: 'Звёзды', spectrum: 'Спектр',
  columns: 'Кристаллы', orbits: 'Орбиты', prism: 'Призма', pulse: 'Импульс', nebula: 'Туманность', horizon: 'Неон',
  kaleidoscope: 'Хромолинии', fireworks: 'Фейерверк', rain: 'Дождь', solar: 'Солнечный ветер', meteors: 'Метеоры',
  notes: 'Ноты', liquid: 'Жидкое стекло', 'mix-flow': 'Переливы Luma',
} as const satisfies Record<(typeof BACKGROUND_EFFECTS)[number], string>;
export const EFFECT_TEMPOS = { calm: { label: 'Спокойный', factor: 1.65 }, normal: { label: 'Обычный', factor: 1 }, fast: { label: 'Быстрый', factor: 0.67 } } as const;
export const START_PAGES = ['player', 'library', 'local', 'search'] as const;
export const SEEK_STEPS = [5, 10, 15, 30] as const;
export const CROSSFADE_TIMES = [0, 2, 4, 6, 8] as const;
export const DATA_LANGUAGES = { system: 'Системный', 'ru-RU': 'Русский', 'en-US': 'English', 'de-DE': 'Deutsch' } as const;
export const WIDGET_BACKGROUNDS = {
  blur: 'Размытый', album: 'Обложка альбома', cover: 'Цвет обложки', glass: 'Матовое стекло', liquid: 'Жидкое стекло',
  aurora: 'Северное сияние', paper: 'Тёплый свет', white: 'Белый', dark: 'Тёмный', black: 'Чёрный',
} as const;
export const WIDGET_SHORTCUT = { label: 'Ctrl + Shift + R', code: 'KeyR', key: 'r', aria: 'Control+Shift+R' } as const;
export type CrossfadeTime = typeof CROSSFADE_TIMES[number];
export type DataLanguage = keyof typeof DATA_LANGUAGES;
export type WidgetBackground = keyof typeof WIDGET_BACKGROUNDS;
export type ThemeName = keyof typeof THEMES;
export type HeroStyle = typeof HERO_STYLES[number];
export type BackgroundEffect = typeof BACKGROUND_EFFECTS[number];
export type EffectTempo = keyof typeof EFFECT_TEMPOS;
export type StartPage = typeof START_PAGES[number];
export type SeekStep = typeof SEEK_STEPS[number];
export type LibraryLayout = 'list' | 'grid';

export interface Appearance {
  theme: ThemeName;
  liquidGlass: Partial<Record<ThemeName, boolean>>;
  accent: string | null;
  hero: HeroStyle;
  effect: BackgroundEffect;
  effectStrength: number;
  effectTempo: EffectTempo;
  audioReactive: boolean;
  nativeFullscreen: boolean;
  fullscreenQueue: boolean;
  compactSidebar: boolean;
  coverColors: boolean;
  motion: boolean;
  tabMotion: boolean;
  fullNumbers: boolean;
  classicDock: boolean;
  dataLanguage: DataLanguage;
  autoTheme: boolean;
  dayTheme: ThemeName;
  widgetBackground: WidgetBackground;
  /** The scene drawn behind the desktop widget; «Эффекты» list, picked separately. */
  widgetEffect: BackgroundEffect;
  macosWidgetEffect?: BackgroundEffect;
  libraryLayout: LibraryLayout;
  /** The now-playing switches the list asked for; all on by default. */
  coverRound: boolean;
  coverOutline: boolean;
  showVolume: boolean;
  showTools: boolean;
  showLyrics: boolean;
  swipeTracks: boolean;
}

export interface PlaybackPreferences {
  startPage: StartPage;
  seekStep: SeekStep;
  autoNext: boolean;
  autoPlay: boolean;
  crossfade: CrossfadeTime;
  rememberQueue: boolean;
  rememberRepeat: boolean;
  rememberShuffle: boolean;
  rememberRecent: boolean;
  publishTrack: boolean;
  successNotices: boolean;
}

export const defaultAppearance: Appearance = {
  theme: 'amber', liquidGlass: {}, accent: null, hero: 'cover', effect: 'aurora', effectStrength: 0.75, effectTempo: 'normal',
  audioReactive: true, nativeFullscreen: true, fullscreenQueue: true, compactSidebar: false, coverColors: true, motion: true,
  tabMotion: true, fullNumbers: false, classicDock: false, dataLanguage: 'system', autoTheme: false, dayTheme: 'ocean',
  widgetBackground: 'blur', widgetEffect: 'aurora', libraryLayout: 'list',
  coverRound: true, coverOutline: true, showVolume: true, showTools: true, showLyrics: true, swipeTracks: true,
};
export const defaultPlayback: PlaybackPreferences = {
  startPage: 'player', seekStep: 5, autoNext: true, autoPlay: false, crossfade: 0,
  rememberQueue: true, rememberRepeat: true, rememberShuffle: true,
  rememberRecent: true, publishTrack: true, successNotices: true,
};
export const isHexColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

/** Keep the standard scene intact while the MacOS layout is active, including scheduled changes. */
export function widgetScene(appearance: Appearance, theme: ThemeName): BackgroundEffect {
  if (theme !== 'macos') return appearance.widgetEffect;
  return appearance.macosWidgetEffect ?? (appearance.widgetEffect === 'track-art' ? 'track-art' : 'liquid');
}

export function liquidGlassEnabled(appearance: Pick<Appearance, 'theme' | 'liquidGlass'>): boolean {
  return appearance.liquidGlass[appearance.theme] ?? appearance.theme === 'macos';
}

function liquidGlassPreferences(value: unknown): Appearance['liquidGlass'] {
  const result: Appearance['liquidGlass'] = {};
  if (!value || typeof value !== 'object') return result;
  for (const theme of Object.keys(THEMES) as ThemeName[]) {
    const setting = Object.hasOwn(value, theme) ? (value as Record<string, unknown>)[theme] : undefined;
    if (typeof setting === 'boolean') result[theme] = setting;
  }
  return result;
}

export function readAppearance(value: unknown): Appearance {
  const data = value as Partial<Appearance> | null | undefined;
  const effect: unknown = data?.effect;
  const oldAppearance = data && typeof data === 'object' && HERO_STYLES.includes(data.hero as HeroStyle) && !Object.hasOwn(data, 'effect');
  return {
    theme: typeof data?.theme === 'string' && Object.hasOwn(THEMES, data.theme) ? data.theme : defaultAppearance.theme,
    liquidGlass: liquidGlassPreferences(data?.liquidGlass),
    accent: isHexColor(data?.accent) ? data.accent.toLowerCase() : null,
    hero: data?.hero && HERO_STYLES.includes(data.hero) ? data.hero : defaultAppearance.hero,
    // Old album backgrounds fall back to the existing layout, without selecting a new effect for the user.
    effect: BACKGROUND_EFFECTS.includes(effect as BackgroundEffect) ? effect as BackgroundEffect
      : effect === 'cover' || oldAppearance ? 'off' : defaultAppearance.effect,
    effectStrength: typeof data?.effectStrength === 'number' && Number.isFinite(data.effectStrength) ? Math.max(0.25, Math.min(1, data.effectStrength)) : defaultAppearance.effectStrength,
    effectTempo: typeof data?.effectTempo === 'string' && Object.hasOwn(EFFECT_TEMPOS, data.effectTempo) ? data.effectTempo : defaultAppearance.effectTempo,
    audioReactive: data?.audioReactive !== false,
    nativeFullscreen: data?.nativeFullscreen !== false,
    fullscreenQueue: data?.fullscreenQueue !== false,
    compactSidebar: data?.compactSidebar === true,
    coverColors: data?.coverColors !== false,
    motion: data?.motion !== false,
    tabMotion: data?.tabMotion !== false,
    fullNumbers: data?.fullNumbers === true,
    classicDock: data?.classicDock === true,
    dataLanguage: typeof data?.dataLanguage === 'string' && Object.hasOwn(DATA_LANGUAGES, data.dataLanguage) ? data.dataLanguage : 'system',
    autoTheme: data?.autoTheme === true,
    dayTheme: typeof data?.dayTheme === 'string' && Object.hasOwn(THEMES, data.dayTheme) ? data.dayTheme : defaultAppearance.dayTheme,
    widgetBackground: typeof data?.widgetBackground === 'string' && Object.hasOwn(WIDGET_BACKGROUNDS, data.widgetBackground) ? data.widgetBackground : 'blur',
    widgetEffect: BACKGROUND_EFFECTS.includes(data?.widgetEffect as BackgroundEffect) ? data!.widgetEffect as BackgroundEffect : (effect !== 'track-art' && BACKGROUND_EFFECTS.includes(effect as BackgroundEffect) ? effect as BackgroundEffect : defaultAppearance.widgetEffect),
    // A profile saved before per-layout scenes has only the active scene.
    ...(BACKGROUND_EFFECTS.includes(data?.macosWidgetEffect as BackgroundEffect)
      ? { macosWidgetEffect: data!.macosWidgetEffect }
      : data?.theme === 'macos' && BACKGROUND_EFFECTS.includes(data.widgetEffect as BackgroundEffect)
        ? { macosWidgetEffect: data.widgetEffect } : {}),
    libraryLayout: data?.libraryLayout === 'grid' ? 'grid' : 'list',
    coverRound: data?.coverRound !== false,
    coverOutline: data?.coverOutline !== false,
    showVolume: data?.showVolume !== false,
    showTools: data?.showTools !== false,
    showLyrics: data?.showLyrics !== false,
    swipeTracks: data?.swipeTracks !== false,
  };
}

export function readPlayback(value: unknown): PlaybackPreferences {
  const data = value as Partial<PlaybackPreferences> | null | undefined;
  const startPage: unknown = data?.startPage;
  return {
    // Removed Music/VK launch destinations now open the merged Home page.
    startPage: START_PAGES.includes(startPage as StartPage) ? startPage as StartPage : defaultPlayback.startPage,
    seekStep: data?.seekStep && SEEK_STEPS.includes(data.seekStep) ? data.seekStep : defaultPlayback.seekStep,
    autoNext: data?.autoNext !== false,
    autoPlay: data?.autoPlay === true,
    crossfade: data?.crossfade && CROSSFADE_TIMES.includes(data.crossfade) ? data.crossfade : 0,
    rememberQueue: data?.rememberQueue !== false,
    rememberRepeat: data?.rememberRepeat !== false,
    rememberShuffle: data?.rememberShuffle !== false,
    rememberRecent: data?.rememberRecent !== false,
    publishTrack: data?.publishTrack !== false,
    successNotices: data?.successNotices !== false,
  };
}

export function scheduledTheme({ theme, autoTheme, dayTheme }: Appearance, hour: number): ThemeName {
  return autoTheme && hour >= 8 && hour < 20 ? dayTheme : theme;
}

export function formatCount(count: number, full = false, language: UiLanguage = 'ru') {
  if (full || count < 1000) return String(count);
  const [scale, suffix] = count >= 1e6 ? [1e6, language === 'en' ? 'M' : 'млн'] as const : [1000, language === 'en' ? 'K' : 'к'] as const;
  return `${Math.floor(count / (scale / 10)) / 10}${suffix}`;
}

function rgb(hex: string): number[] {
  return [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((byte) => {
    const channel = byte / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}

export function contrastRatio(a: string, b: string) {
  const [lo, hi] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (hi + 0.05) / (lo + 0.05);
}

const tintToward = (hex: string, target: 0 | 255, amount: number) => `#${rgb(hex)
  .map((byte) => Math.round(byte + (target - byte) * amount).toString(16).padStart(2, '0')).join('')}`;

/** Preserve the selected hue while keeping custom accents legible on either material. */
export function accentFor(appearance: Appearance): string {
  const theme = THEMES[appearance.theme];
  const base = isHexColor(appearance.accent) ? appearance.accent : theme.accent;
  const target = appearance.theme === 'macos' ? 0 : 255;
  for (let step = 0; step <= 20; step++) {
    const candidate = step === 0 ? base : tintToward(base, target, step / 20);
    if (contrastRatio(candidate, theme.raised) >= 4.5) return candidate;
  }
  return target === 0 ? '#000000' : '#ffffff';
}

export function themeVariables(appearance: Appearance) {
  const theme = THEMES[appearance.theme];
  const accent = accentFor(appearance);
  return {
    '--chrome-bg': theme.chrome, '--sidebar-bg': theme.side, '--panel-bg': theme.panel, '--raised-bg': theme.raised,
    '--stage-bg': theme.stage, '--stage-glow': theme.glow,
    '--accent': accent, '--accent-light': tintToward(accent, appearance.theme === 'macos' ? 0 : 255, 0.20),
    '--accent-ink': contrastRatio(accent, '#151419') >= contrastRatio(accent, '#ffffff') ? '#151419' : '#ffffff',
  };
}

export function shouldAdvanceAfterEnd(settings: PlaybackPreferences, repeat: 'off' | 'one' | 'all') {
  return settings.autoNext || repeat === 'one';
}

const generatedTones = ['#b27559', '#8f72b7', '#4a9e91', '#657eb3', '#ba7896', '#9d8959'];
export function artworkTone(key: string): string {
  let hash = 0;
  for (const character of key) hash = (Math.imul(31, hash) + (character.codePointAt(0) ?? 0)) >>> 0;
  return generatedTones[hash % generatedTones.length];
}

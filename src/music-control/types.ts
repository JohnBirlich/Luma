import type { Repeat } from '../shared/queue.js';

/**
 * The services Luma drives. Their order is the order the registry falls back
 * to when two of them claim the stage at the same moment.
 */
export const MUSIC_PROVIDERS = ['vk', 'yandex', 'spotify', 'youtube', 'soundcloud', 'apple'] as const;
export type MusicProviderId = typeof MUSIC_PROVIDERS[number];

export const readMusicProvider = (value: unknown): MusicProviderId | undefined =>
  typeof value === 'string' && (MUSIC_PROVIDERS as readonly string[]).includes(value) ? value as MusicProviderId : undefined;

/** A capability is a feature a service can be asked for, never a command shape. */
export const MUSIC_FEATURES = ['play', 'pause', 'next', 'previous', 'seek', 'volume', 'mute', 'repeat', 'shuffle', 'like', 'dislike', 'favorite'] as const;
export type MusicFeature = typeof MUSIC_FEATURES[number];

export type MusicRepeat = Repeat;

/**
 * What an adapter read from its page. Deliberately neutral: no service field names,
 * no DOM, no ratios. `capabilities` is what *this* page reported right now.
 */
export interface MusicSnapshot {
  readonly title?: string;
  readonly artist?: string;
  readonly playing: boolean;
  readonly position?: number;
  readonly duration?: number;
  readonly artwork?: string;
  readonly volume?: number;
  readonly muted?: boolean;
  readonly repeat?: MusicRepeat;
  readonly shuffle?: boolean;
  readonly liked?: boolean;
  readonly disliked?: boolean;
  readonly favorite?: boolean;
  /** Features the page itself reports as available at this moment. */
  readonly capabilities?: readonly MusicFeature[];
}

/** A snapshot with the bookkeeping the core adds. */
export interface MusicState extends MusicSnapshot {
  readonly provider: MusicProviderId;
  /** Monotonic per provider; a lower value never replaces a higher one. */
  readonly revision: number;
  readonly at: number;
}

export type MusicCommand =
  | { readonly kind: 'play' }
  | { readonly kind: 'pause' }
  | { readonly kind: 'toggle' }
  | { readonly kind: 'next' }
  | { readonly kind: 'previous' }
  | { readonly kind: 'seek'; readonly position: number }
  | { readonly kind: 'volume'; readonly level: number }
  | { readonly kind: 'mute' }
  | { readonly kind: 'toggleLike' }
  | { readonly kind: 'toggleDislike' }
  | { readonly kind: 'toggleFavorite' }
  | { readonly kind: 'toggleShuffle' }
  | { readonly kind: 'cycleRepeat' };

export type MusicCommandKind = MusicCommand['kind'];

export const MUSIC_COMMAND_KINDS: readonly MusicCommandKind[] = [
  'play', 'pause', 'toggle', 'next', 'previous', 'seek', 'volume', 'mute',
  'toggleLike', 'toggleDislike', 'toggleFavorite', 'toggleShuffle', 'cycleRepeat',
];

/** Which feature a command needs; `undefined` means "the adapter decides". */
export const commandFeature = (command: MusicCommand): MusicFeature | undefined => {
  switch (command.kind) {
    case 'play': return 'play';
    case 'pause': return 'pause';
    case 'toggle': return 'play';
    case 'next': return 'next';
    case 'previous': return 'previous';
    case 'seek': return 'seek';
    case 'volume': return 'volume';
    case 'mute': return 'mute';
    case 'toggleShuffle': return 'shuffle';
    case 'cycleRepeat': return 'repeat';
    case 'toggleLike': return 'like';
    case 'toggleDislike': return 'dislike';
    case 'toggleFavorite': return 'favorite';
    default: return undefined;
  }
};

const bounded = (value: unknown, max: number) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max;

/**
 * Commands cross IPC in later phases, so their shape is validated here rather than
 * trusted: a malformed seek must never reach a page script.
 */
export function readMusicCommand(value: unknown): MusicCommand | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const data = value as Record<string, unknown>;
  const kind = data.kind;
  if (typeof kind !== 'string' || !(MUSIC_COMMAND_KINDS as readonly string[]).includes(kind)) return undefined;
  if (kind === 'seek') return bounded(data.position, 7 * 24 * 3600) ? { kind, position: data.position as number } : undefined;
  if (kind === 'volume') return bounded(data.level, 1) ? { kind, level: data.level as number } : undefined;
  return { kind: kind as MusicCommandKind } as MusicCommand;
}

export interface MusicCapabilities {
  /** What the adapter can do in principle, on any page of this service. */
  readonly declared: ReadonlySet<MusicFeature>;
  /** What the page reports right now. */
  readonly available: ReadonlySet<MusicFeature>;
}

export const NO_CAPABILITIES: MusicCapabilities = { declared: new Set<MusicFeature>(), available: new Set<MusicFeature>() };

/** A feature is offered only when the adapter declares it *and* the page answers for it. */
export const supportsFeature = (capabilities: MusicCapabilities | undefined, feature: MusicFeature) =>
  !!capabilities && capabilities.declared.has(feature) && capabilities.available.has(feature);

export const MUSIC_ERROR_CODES = ['unsupported', 'unavailable', 'invalid', 'timeout', 'cancelled', 'failed', 'unconfirmed', 'no-track'] as const;
export type MusicErrorCode = typeof MUSIC_ERROR_CODES[number];

export type MusicResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: MusicErrorCode; readonly detail?: string };

export const musicOk = (): MusicResult => ({ ok: true });
export const musicFailure = (error: MusicErrorCode, detail?: string): MusicResult => (detail ? { ok: false, error, detail } : { ok: false, error });

/** Russian wording for the few codes a listener can actually see. */
export function musicErrorText(result: MusicResult): string | undefined {
  if (result.ok) return undefined;
  switch (result.error) {
    case 'unsupported': return 'Сервис не поддерживает это действие.';
    case 'unavailable': return 'Сервис сейчас недоступен.';
    case 'no-track': return 'Сервис не показывает трек.';
    case 'timeout': return 'Сервис не ответил вовремя.';
    case 'cancelled': return 'Действие отменено.';
    case 'unconfirmed': return 'Команда отправлена, но сервис не подтвердил изменение.';
    case 'invalid': return 'Некорректная команда.';
    default: return 'Сервис не принял действие.';
  }
}

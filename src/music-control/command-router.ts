import type { CapabilitiesManager } from './capabilities-manager.js';
import type { EventBus } from './event-bus.js';
import { toResult, MusicControlError } from './errors.js';
import type { ProviderRegistry } from './provider-registry.js';
import { musicFailure, musicOk, readMusicCommand } from './types.js';
import type { MusicCommand, MusicProviderId, MusicResult, MusicSnapshot } from './types.js';

const commandPrefix = Math.random().toString(36).slice(2);
let commandSequence = 0;

export interface MusicCommandEvent {
  readonly provider: MusicProviderId;
  readonly command: MusicCommand;
  readonly result: MusicResult;
  readonly ms: number;
}

export interface RouterOptions {
  /** A transport press is a click on a page; five seconds is already a broken page. */
  readonly timeoutMs?: number;
  /** Seeking waits for the page to move its own bar, which is slower than a click. */
  readonly seekTimeoutMs?: number;
  /** Two identical presses within this window are one command (a double click). */
  readonly dedupeMs?: number;
}

interface Tracked {
  readonly controller: AbortController;
  readonly kind: MusicCommand['kind'];
  readonly startedAt: number;
  readonly promise: Promise<MusicResult>;
}

const validate = (command: MusicCommand): MusicResult | undefined => {
  if (command.kind === 'seek' && (!Number.isFinite(command.position) || command.position < 0)) return musicFailure('invalid', 'seek position');
  if (command.kind === 'volume' && (!Number.isFinite(command.level) || command.level < 0 || command.level > 1)) return musicFailure('invalid', 'volume level');
  return undefined;
};

function observedSwitch(command: MusicCommand, snapshot: MusicSnapshot) {
  switch (command.kind) {
    case 'toggle': return snapshot.playing;
    case 'mute': return snapshot.muted;
    case 'toggleLike': return snapshot.liked;
    case 'toggleDislike': return snapshot.disliked;
    case 'toggleFavorite': return snapshot.favorite;
    case 'toggleShuffle': return snapshot.shuffle;
    case 'cycleRepeat': return snapshot.repeat;
    default: return undefined;
  }
}

/**
 * One gate for every service command. It owns the four things the callers must not each
 * invent: the capability check, single-flight de-duplication of a double press,
 * cancellation of a superseded command, and a timeout with a coded result.
 *
 * Failures are returned, never thrown: a page that hangs or a service that refuses must
 * not stop another service from being controlled.
 */
export class CommandRouter {
  private readonly inFlight = new Map<MusicProviderId, Map<string, Tracked>>();
  private readonly timeoutMs: number;
  private readonly seekTimeoutMs: number;
  private readonly dedupeMs: number;

  constructor(
    private readonly registry: ProviderRegistry,
    private readonly capabilities: CapabilitiesManager,
    private readonly bus: EventBus<MusicCommandEvent>,
    options: RouterOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 5_000;
    this.seekTimeoutMs = options.seekTimeoutMs ?? 7_000;
    this.dedupeMs = options.dedupeMs ?? 150;
  }

  execute(provider: MusicProviderId, raw: MusicCommand): Promise<MusicResult> {
    const command = readMusicCommand(raw);
    const started = Date.now();
    if (!command) return Promise.resolve(this.report(provider, raw, musicFailure('invalid'), started));
    const invalid = validate(command);
    if (invalid) return Promise.resolve(this.report(provider, command, invalid, started));

    const adapter = this.registry.get(provider);
    if (!adapter) return Promise.resolve(this.report(provider, command, musicFailure('unavailable'), started));
    const snapshot = adapter.snapshot();
    if (!snapshot) return Promise.resolve(this.report(provider, command, musicFailure('unavailable'), started));
    if (!this.capabilities.canExecute(adapter, command, snapshot)) {
      return Promise.resolve(this.report(provider, command, musicFailure('unsupported'), started));
    }

    const perProvider = this.inFlight.get(provider) ?? new Map<string, Tracked>();
    this.inFlight.set(provider, perProvider);
    // If the player has already reported the new switch position, a press now
    // targets the opposite state. It is not a duplicate of the earlier gesture.
    const key = JSON.stringify([command, observedSwitch(command, snapshot)]);
    const existing = perProvider.get(key);
    // A double press on the same observed control shares the first answer.
    if (existing && started - existing.startedAt <= this.dedupeMs) return existing.promise;
    // A newer command of the same kind supersedes the older one; the older answers
    // `cancelled` instead of succeeding late and confusing the caller.
    for (const other of perProvider.values()) {
      if (other.kind === command.kind) other.controller.abort();
    }

    const controller = new AbortController();
    const timeout = command.kind === 'seek' ? this.seekTimeoutMs : this.timeoutMs;
    const promise = this.run(provider, command, controller, timeout, started);
    const tracked: Tracked = { controller, kind: command.kind, startedAt: started, promise };
    perProvider.set(key, tracked);
    void promise.finally(() => {
      if (perProvider.get(key) === tracked) perProvider.delete(key);
      if (!perProvider.size && this.inFlight.get(provider) === perProvider) this.inFlight.delete(provider);
    });
    return promise;
  }

  private async run(provider: MusicProviderId, command: MusicCommand, controller: AbortController, timeoutMs: number, started: number): Promise<MusicResult> {
    const adapter = this.registry.get(provider);
    if (!adapter) return this.report(provider, command, musicFailure('unavailable'), started);
    const request = { id: `${commandPrefix}-${++commandSequence}`, expiresAt: started + timeoutMs };
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    let onAbort: (() => void) | undefined;
    const cancelled = new Promise<MusicResult>((resolve) => {
      onAbort = () => resolve(musicFailure(timedOut ? 'timeout' : 'cancelled'));
      controller.signal.addEventListener('abort', onAbort, { once: true });
      timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    });
    try {
      const work = adapter.execute(command, controller.signal, request).then(
        (result) => result === true || result === 'applied' ? musicOk()
          : musicFailure(result === 'unconfirmed' ? 'unconfirmed' : result === 'cancelled' ? 'cancelled' : 'failed'),
        (error: unknown) => toResult(error, controller.signal),
      );
      const result = await Promise.race([work, cancelled]);
      return this.report(provider, command, result, started);
    } catch (error) {
      return this.report(provider, command, toResult(error, controller.signal), started);
    } finally {
      if (timer) clearTimeout(timer);
      if (onAbort) controller.signal.removeEventListener('abort', onAbort);
    }
  }

  private report(provider: MusicProviderId, command: MusicCommand, result: MusicResult, started: number) {
    this.bus.emit({ provider, command, result, ms: Date.now() - started });
    return result;
  }

  /** A pane that closed (or a page that reloaded) has nothing left in flight. */
  cancel(provider?: MusicProviderId) {
    const groups = provider ? [this.inFlight.get(provider)] : [...this.inFlight.values()];
    for (const group of groups) {
      for (const tracked of group?.values() ?? []) tracked.controller.abort();
    }
    if (provider) this.inFlight.delete(provider); else this.inFlight.clear();
  }

  get pending() {
    let count = 0;
    for (const group of this.inFlight.values()) count += group.size;
    return count;
  }
}

export { MusicControlError };

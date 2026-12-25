import { createSpotifyAdapter } from './adapters/spotify.js';
import { createVkAdapter } from './adapters/vk.js';
import type { VkAdapterPort } from './adapters/vk.js';
import { createYandexAdapter } from './adapters/yandex.js';
import type { WebAdapterPort } from './adapters/web.js';
import { CapabilitiesManager } from './capabilities-manager.js';
import { CommandRouter } from './command-router.js';
import type { MusicCommandEvent, RouterOptions } from './command-router.js';
import { EventBus } from './event-bus.js';
import { PlaybackCoordinator } from './playback-coordinator.js';
import type { PlaybackReading, PlaybackSource } from './playback-coordinator.js';
import { ProviderRegistry } from './provider-registry.js';
import { ServiceDetector } from './service-detector.js';
import type { MusicFocus } from './service-detector.js';
import { MusicStateManager } from './state-manager.js';
import type { MusicStateEvent } from './state-manager.js';
import { NO_CAPABILITIES, supportsFeature } from './types.js';
import type { MusicCapabilities, MusicCommand, MusicFeature, MusicProviderId, MusicResult, MusicState } from './types.js';
import { createWebAdapter } from './adapters/web.js';
import { WEB_SITES, type WebSiteId } from '../shared/web-site.js';

export interface MusicControlPorts {
  /** Present while a VK guest exists; the pane's own preload call is the only way out. */
  readonly vk?: VkAdapterPort;
  /** The page being browsed is independent of every provider's playback port. */
  readonly web?: Partial<Record<WebSiteId, WebAdapterPort>>;
  readonly local?: { playing(): boolean; pause(): boolean };
}

/**
 * The composition root: registry + capabilities + state + detector + router + coordinator.
 *
 * It deliberately owns no DOM, no IPC channel and no React state. Every service keeps its
 * own implementation (the VK guest, the web guest, their preloads and their page scripts);
 * this layer only decides *who* is addressed, *what* is offered and *whether* the answer
 * was accepted.
 */
export class MusicControl {
  private readonly stateBus = new EventBus<MusicStateEvent>();
  private readonly commandBus = new EventBus<MusicCommandEvent>();
  private readonly registry = new ProviderRegistry();
  private readonly capabilities = new CapabilitiesManager();
  private readonly states = new MusicStateManager(this.stateBus);
  private readonly detector = new ServiceDetector();
  private readonly router: CommandRouter;
  private readonly coordinator: PlaybackCoordinator;
  private vk?: VkAdapterPort;
  private readonly web = new Map<WebSiteId, WebAdapterPort>();
  private local?: MusicControlPorts['local'];

  constructor(ports: MusicControlPorts = {}, options: RouterOptions = {}) {
    this.router = new CommandRouter(this.registry, this.capabilities, this.commandBus, options);
    this.coordinator = new PlaybackCoordinator(async (source) => {
      if (source === 'local') return this.local?.pause() ?? true;
      const web = source === 'vk' ? undefined : this.web.get(source);
      if (web?.state()?.playbackPlaying === true && !this.supports(source, 'pause')) {
        const result = await web.command('pause');
        return result === true || result === 'applied';
      }
      return (await this.router.execute(source, { kind: 'pause' })).ok;
    });
    this.stateBus.subscribe(({ state }) => { this.detector.note(state); });
    this.attach(ports);
  }

  /**
   * Mounting is idempotent: a renderer calls this on every render with the same port
   * objects, and only a real change (a different pane, a closed guest) rebuilds anything.
   */
  attach(ports: MusicControlPorts) {
    if (ports.vk && ports.vk !== this.vk) {
      this.vk = ports.vk;
      this.registry.register(createVkAdapter(ports.vk));
    } else if (!ports.vk && this.vk) {
      this.vk = undefined;
      this.detach('vk');
    }
    this.local = ports.local;
    for (const site of WEB_SITES) {
      const port = ports.web?.[site];
      if (port === this.web.get(site)) continue;
      this.detach(site);
      this.web.delete(site);
      if (port) {
        this.web.set(site, port);
        this.registry.register(site === 'spotify' ? createSpotifyAdapter(port)
          : site === 'yandex' ? createYandexAdapter(port)
          : createWebAdapter(site, port, ['play', 'pause', 'previous', 'next', 'seek', 'volume', 'mute', 'shuffle', 'repeat', 'like']));
      }
    }
  }

  private detach(provider: MusicProviderId) {
    this.registry.remove(provider);
    this.capabilities.clear();
    this.detector.forget(provider);
    this.states.clear(provider);
    this.router.cancel(provider);
  }

  /**
   * One poll of every mounted service: publish what changed, then answer who owns the
   * stage. Called from the renderer's existing poll cadence, so no new timer appears.
   */
  sync(now = Date.now(), arbitrate = true): MusicFocus {
    const readings: PlaybackReading[] = [{ provider: 'local', playing: this.local?.playing() ?? false }];
    for (const adapter of this.registry.list()) {
      const snapshot = adapter.snapshot();
      const webState = adapter.id === 'vk' ? undefined : this.web.get(adapter.id)?.state();
      const playbackPlaying = webState?.playbackPlaying;
      if (!snapshot) {
        if (this.states.get(adapter.id)) {
          this.states.clear(adapter.id);
          this.detector.forget(adapter.id);
        }
        if (playbackPlaying !== undefined) readings.push({ provider: adapter.id, playing: playbackPlaying });
        continue;
      }
      this.capabilities.remember(adapter, snapshot);
      this.states.publish(adapter.id, snapshot, { at: now });
      readings.push({ provider: adapter.id, playing: playbackPlaying ?? snapshot.playing });
    }
    this.coordinator.update(readings, now, arbitrate);
    return this.detector.focus(now);
  }

  playbackOwner(): PlaybackSource { return this.coordinator.owner; }

  prepare(source: PlaybackSource) {
    this.sync(Date.now(), false);
    return this.coordinator.prepare(source);
  }

  prepareLocal() { return this.prepare('local'); }

  select(source: PlaybackSource) {
    this.sync(Date.now(), false);
    return this.coordinator.select(source);
  }

  stopAll() {
    this.sync(Date.now(), false);
    return this.coordinator.stopAll();
  }

  execute(provider: MusicProviderId, command: MusicCommand): Promise<MusicResult> {
    this.detector.noteCommand(provider);
    return this.router.execute(provider, command);
  }

  focus(now = Date.now()): MusicFocus { return this.detector.focus(now); }

  stateOf(provider: MusicProviderId): MusicState | undefined { return this.states.get(provider); }

  capabilitiesOf(provider: MusicProviderId): MusicCapabilities {
    const adapter = this.registry.get(provider);
    return adapter ? this.capabilities.resolve(adapter) : NO_CAPABILITIES;
  }

  supports(provider: MusicProviderId, feature: MusicFeature): boolean {
    const adapter = this.registry.get(provider);
    return !!adapter && supportsFeature(this.capabilities.resolve(adapter), feature);
  }

  onState(listener: (event: MusicStateEvent) => void) { return this.stateBus.subscribe(listener); }

  onCommand(listener: (event: MusicCommandEvent) => void) { return this.commandBus.subscribe(listener); }

  dispose() {
    this.router.cancel();
    this.registry.dispose();
    this.states.clear();
    this.detector.reset();
    this.coordinator.clear();
    this.stateBus.clear();
    this.commandBus.clear();
    this.vk = undefined;
    this.web.clear();
    this.local = undefined;
  }
}

export const createMusicControl = (ports: MusicControlPorts = {}, options: RouterOptions = {}) => new MusicControl(ports, options);

export type { MusicCommandEvent, RouterOptions } from './command-router.js';
export type { MusicStateEvent } from './state-manager.js';
export type { MusicFocus } from './service-detector.js';
export type { VkAdapterPort } from './adapters/vk.js';
export type { WebAdapterPort } from './adapters/web.js';
export type {
  MusicCapabilities, MusicCommand, MusicCommandKind, MusicErrorCode, MusicFeature, MusicProviderId, MusicResult, MusicSnapshot, MusicState,
} from './types.js';
export { MUSIC_FEATURES, MUSIC_PROVIDERS, MUSIC_COMMAND_KINDS, commandFeature, musicErrorText, readMusicCommand, readMusicProvider, supportsFeature } from './types.js';
export { MusicControlError, toResult } from './errors.js';

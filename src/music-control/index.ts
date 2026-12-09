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
import { ProviderRegistry } from './provider-registry.js';
import { ServiceDetector } from './service-detector.js';
import type { MusicFocus } from './service-detector.js';
import { MusicStateManager } from './state-manager.js';
import type { MusicStateEvent } from './state-manager.js';
import { NO_CAPABILITIES, supportsFeature } from './types.js';
import type { MusicCapabilities, MusicCommand, MusicFeature, MusicProviderId, MusicResult, MusicState } from './types.js';
import type { WebSiteId } from '../shared/web-site.js';

export interface MusicControlPorts {
  /** Present while a VK guest exists; the pane's own preload call is the only way out. */
  readonly vk?: VkAdapterPort;
  /** At most one web service is open at a time, so its site travels with the port. */
  readonly web?: { readonly site: WebSiteId; readonly port: WebAdapterPort };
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
  private web?: { site: WebSiteId; port: WebAdapterPort };

  constructor(ports: MusicControlPorts = {}, options: RouterOptions = {}) {
    this.router = new CommandRouter(this.registry, this.capabilities, this.commandBus, options);
    this.coordinator = new PlaybackCoordinator(this.router);
    this.stateBus.subscribe(({ state }) => {
      this.detector.note(state);
      void this.coordinator.observe(state, this.states.all());
    });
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
    const web = ports.web;
    if (web && (web.site !== this.web?.site || web.port !== this.web?.port)) {
      if (this.web) this.detach(this.web.site);
      this.web = web;
      this.registry.register(web.site === 'spotify' ? createSpotifyAdapter(web.port) : createYandexAdapter(web.port));
    } else if (!web && this.web) {
      this.detach(this.web.site);
      this.web = undefined;
    }
  }

  private detach(provider: MusicProviderId) {
    this.registry.remove(provider);
    this.capabilities.clear();
    this.detector.forget(provider);
    this.states.clear(provider);
    this.coordinator.forget(provider);
    this.router.cancel(provider);
  }

  /**
   * One poll of every mounted service: publish what changed, then answer who owns the
   * stage. Called from the renderer's existing poll cadence, so no new timer appears.
   */
  sync(now = Date.now()): MusicFocus {
    for (const adapter of this.registry.list()) {
      const snapshot = adapter.snapshot();
      if (!snapshot) {
        if (this.states.get(adapter.id)) {
          this.states.clear(adapter.id);
          this.detector.forget(adapter.id);
          this.coordinator.forget(adapter.id);
        }
        continue;
      }
      this.capabilities.remember(adapter, snapshot);
      this.states.publish(adapter.id, snapshot, { at: now });
    }
    void this.coordinator.reconcile(this.states.all(), now);
    return this.detector.focus(now);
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
    this.web = undefined;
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

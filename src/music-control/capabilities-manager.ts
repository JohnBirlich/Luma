import type { MusicAdapter } from './adapter.js';
import { NO_CAPABILITIES, supportsFeature } from './types.js';
import type { MusicCapabilities, MusicCommand, MusicFeature, MusicSnapshot } from './types.js';
import { commandFeature } from './types.js';

/**
 * Static and dynamic capabilities are kept apart on purpose. `declared` is the adapter's
 * own promise ("this service has a heart button"), `available` is what the page reported
 * in its last snapshot ("the heart is on screen and readable now"). A feature is offered
 * only when both agree, so a service that hides a control never gets a dead button.
 */
export class CapabilitiesManager {
  private readonly cache = new Map<string, MusicCapabilities>();

  resolve(adapter: MusicAdapter, snapshot?: MusicSnapshot): MusicCapabilities {
    const current = snapshot ?? adapter.snapshot();
    if (!current) return { declared: adapter.declared, available: new Set<MusicFeature>() };
    const reported = current.capabilities;
    // A page that reports nothing is treated as "no dynamic answer", not as "everything".
    const available = new Set<MusicFeature>();
    if (reported) {
      for (const feature of reported) if (adapter.declared.has(feature)) available.add(feature);
    }
    return { declared: adapter.declared, available };
  }

  supports(adapter: MusicAdapter, feature: MusicFeature): boolean {
    const key = `${adapter.id}:${feature}`;
    const cached = this.cache.get(key);
    if (cached) return supportsFeature(cached, feature);
    const resolved = this.resolve(adapter);
    this.cache.set(key, resolved);
    return supportsFeature(resolved, feature);
  }

  /** Called by the core whenever a snapshot is published, so a cache never goes stale. */
  remember(adapter: MusicAdapter, snapshot?: MusicSnapshot) {
    const resolved = this.resolve(adapter, snapshot);
    this.cache.clear();
    for (const feature of resolved.declared) this.cache.set(`${adapter.id}:${feature}`, resolved);
  }

  canExecute(adapter: MusicAdapter, command: MusicCommand, snapshot?: MusicSnapshot): boolean {
    const feature = command.kind === 'toggle' ? undefined : commandFeature(command);
    const resolved = this.resolve(adapter, snapshot);
    if (!resolved.available.size) return false;
    if (command.kind === 'toggle') {
      // A toggle needs either play or pause: a page that shows no transport cannot answer.
      return supportsFeature(resolved, 'play') || supportsFeature(resolved, 'pause');
    }
    return !!feature && supportsFeature(resolved, feature);
  }

  capabilitiesOf(adapter: MusicAdapter | undefined): MusicCapabilities {
    return adapter ? this.resolve(adapter) : NO_CAPABILITIES;
  }

  clear() { this.cache.clear(); }
}

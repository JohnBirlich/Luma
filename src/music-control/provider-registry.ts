import type { MusicAdapter } from './adapter.js';
import type { MusicProviderId } from './types.js';

/**
 * The single place that knows which services exist. Registration is idempotent per
 * provider: re-registering replaces the adapter (a re-open of a pane), and looking up a
 * service that was never mounted is an empty answer, not an error.
 */
export class ProviderRegistry {
  private readonly adapters = new Map<MusicProviderId, MusicAdapter>();

  register(adapter: MusicAdapter) {
    const existing = this.adapters.get(adapter.id);
    if (existing && existing !== adapter) existing.dispose();
    this.adapters.set(adapter.id, adapter);
    return () => {
      if (this.adapters.get(adapter.id) === adapter) this.adapters.delete(adapter.id);
    };
  }

  remove(id: MusicProviderId) {
    const adapter = this.adapters.get(id);
    if (!adapter) return;
    this.adapters.delete(id);
    adapter.dispose();
  }

  get(id: MusicProviderId) { return this.adapters.get(id); }

  has(id: MusicProviderId) { return this.adapters.has(id); }

  list(): MusicAdapter[] { return [...this.adapters.values()]; }

  ids(): MusicProviderId[] { return [...this.adapters.keys()]; }

  /** Every adapter that can answer for itself right now. */
  live() { return this.list().filter((adapter) => adapter.snapshot() !== undefined); }

  dispose() {
    for (const adapter of this.adapters.values()) adapter.dispose();
    this.adapters.clear();
  }
}

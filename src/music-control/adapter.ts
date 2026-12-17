import type { ProviderCommandRequest, ProviderCommandResult } from '../shared/provider-command.js';
import type { MusicCommand, MusicFeature, MusicProviderId, MusicSnapshot } from './types.js';

/**
 * One service. An adapter is a *translation* layer only: it reads its own page's
 * snapshot, declares what its service can do, and maps a neutral command onto the one
 * call that service already understands. It must not reach into another service.
 */
export interface MusicAdapter {
  readonly id: MusicProviderId;
  /** Everything the service can do on a page that answers; the page narrows this. */
  readonly declared: ReadonlySet<MusicFeature>;
  /** `undefined` means "this service is not on screen / not ready right now". */
  snapshot(): MusicSnapshot | undefined;
  /**
   * Runs one command. Resolves `true` only when the service accepted it; the router
   * adds timeouts, cancellation and error codes around it.
   */
  execute(command: MusicCommand, signal: AbortSignal, request?: ProviderCommandRequest): Promise<boolean | ProviderCommandResult>;
  dispose(): void;
}

export const featureSet = (features: readonly MusicFeature[]): ReadonlySet<MusicFeature> => new Set(features);

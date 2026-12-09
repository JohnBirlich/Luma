import { MUSIC_PROVIDERS } from './types.js';
import type { MusicProviderId, MusicState } from './types.js';

export interface MusicFocus {
  /** The service a command should be addressed to: the one playing, else the last one used. */
  readonly active?: MusicProviderId;
  readonly playing?: MusicProviderId;
  /** Survives a pause: the service the listener last chose does not lose the selection. */
  readonly last?: MusicProviderId;
}

/**
 * Who owns «Сейчас играет». Three answers are kept apart on purpose:
 *
 * * `playing` — the service that is audible right now, confirmed for `settleMs` so a
 *   single flickering poll cannot hand the stage over;
 * * `last` — the service that last became audible or received a command. A pause never
 *   clears it, which is what keeps the selection after pressing pause;
 * * `active` — `playing`, or `last` when nothing is audible.
 *
 * A reading older than `maxAge` is ignored: a closed pane keeps its last snapshot, and
 * that snapshot must not claim the stage forever.
 */
export class ServiceDetector {
  private readonly states = new Map<MusicProviderId, MusicState>();
  private readonly playingSince = new Map<MusicProviderId, number>();
  private last?: MusicProviderId;

  constructor(private readonly settleMs = 400, private readonly maxAge = 5_000) {}

  note(state: MusicState): void {
    this.states.set(state.provider, state);
    if (!state.playing) {
      this.playingSince.delete(state.provider);
      return;
    }
    if (!this.playingSince.has(state.provider)) this.playingSince.set(state.provider, state.at);
    this.last = state.provider;
  }

  /** A command is an explicit choice, even while the service is paused. */
  noteCommand(provider: MusicProviderId) { this.last = provider; }

  forget(provider: MusicProviderId) {
    this.states.delete(provider);
    this.playingSince.delete(provider);
    if (this.last === provider) this.last = undefined;
  }

  focus(now = Date.now()): MusicFocus {
    let playing: MusicProviderId | undefined;
    for (const provider of MUSIC_PROVIDERS) {
      const state = this.states.get(provider);
      if (!state?.playing || now - state.at > this.maxAge) continue;
      const since = this.playingSince.get(provider) ?? state.at;
      if (now - since < this.settleMs) continue;
      playing = provider;
      break;
    }
    return { ...(playing ? { playing } : {}), ...(playing ?? this.last ? { active: playing ?? this.last } : {}), ...(this.last ? { last: this.last } : {}) };
  }

  reset() {
    this.states.clear();
    this.playingSince.clear();
    this.last = undefined;
  }
}

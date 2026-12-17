import type { ProviderCommandRequest } from '../src/shared/provider-command.js';

/** The main process owns command freshness. Only a live, unexpired lease may press a control. */
export class ProviderCommandGate {
  private readonly pending = new Map<string, ProviderCommandRequest>();
  private currentDocument = 0;

  get revision() { return this.currentDocument; }

  invalidate() {
    this.currentDocument++;
    this.pending.clear();
  }

  begin(lane: string, request: ProviderCommandRequest, live: () => boolean) {
    const revision = this.currentDocument;
    this.pending.set(lane, request);
    return {
      live: () => live() && revision === this.currentDocument
        && this.pending.get(lane) === request && request.expiresAt > Date.now(),
      done: () => { if (this.pending.get(lane) === request) this.pending.delete(lane); },
    };
  }

  cancel(id: unknown) {
    for (const [lane, request] of this.pending) {
      if (request.id === id) this.pending.delete(lane);
    }
  }
}

export function commandLane(action: string) {
  if (['play', 'pause', 'toggle', 'next', 'previous'].includes(action)) return 'transport';
  if (action === 'volume' || action === 'mute') return 'level';
  return action;
}

export function commandScript(js: string, url: string, originTime: number, expiresAt: number) {
  return `(() => Date.now() < ${expiresAt} && location.href === ${JSON.stringify(url)} && performance.timeOrigin === ${originTime} ? (${js}) : false)()`;
}

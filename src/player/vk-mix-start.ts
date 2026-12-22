import type { VkSiteState } from '../shared/vk-site';

type MixView = { id: number; resetting: boolean; state: Pick<VkSiteState, 'phase' | 'signIn'> };
type MixResult = 'started' | 'sign-in' | 'timeout' | 'failed' | 'source-busy' | 'cancelled';
interface MixPort {
  current(): MixView | undefined;
  open(): number | undefined;
  prepare(): Promise<boolean>;
  play(): Promise<boolean>;
}

function waitForReady(current: MixPort['current'], id: number, signal: AbortSignal, timeout: number): Promise<'ready' | Exclude<MixResult, 'started'>> {
  return new Promise(resolve => {
    const deadline = Date.now() + timeout;
    let timer: ReturnType<typeof setTimeout>;
    const finish = (result: 'ready' | Exclude<MixResult, 'started'>) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      resolve(result);
    };
    const abort = () => finish('cancelled');
    const check = () => {
      const session = current();
      if (signal.aborted || session?.id !== id || session.resetting || session.state.phase === 'closed') return finish('cancelled');
      if (session.state.signIn) return finish('sign-in');
      if (session.state.phase === 'failed') return finish('failed');
      if (session.state.phase === 'ready') return finish('ready');
      const left = deadline - Date.now();
      if (left <= 0) return finish('timeout');
      timer = setTimeout(check, Math.min(120, left));
    };
    signal.addEventListener('abort', abort, { once: true });
    check();
  });
}

/** Pin the click to one guest, irrespective of how soon React publishes the first render. */
export function createVkMixStart() {
  let active: { controller: AbortController; result: Promise<MixResult> } | undefined;
  return {
    cancel() { active?.controller.abort(); },
    start(port: MixPort, timeout = 12_000): Promise<MixResult> {
      if (active) return active.result;
      const controller = new AbortController();
      const result = Promise.resolve().then(async (): Promise<MixResult> => {
        if (controller.signal.aborted) return 'cancelled';
        const first = port.current();
        const id = first && first.state.phase !== 'failed' && first.state.phase !== 'closed' ? first.id : port.open();
        if (id === undefined) return 'failed';
        const state = await waitForReady(port.current, id, controller.signal, timeout);
        if (state !== 'ready') return state;
        const now = port.current();
        if (controller.signal.aborted || now?.id !== id || now.resetting || now.state.phase !== 'ready') return 'cancelled';
        if (now.state.signIn) return 'sign-in';
        const prepared = await port.prepare();
        const confirmed = port.current();
        if (controller.signal.aborted || confirmed?.id !== id || confirmed.resetting || confirmed.state.phase !== 'ready') return 'cancelled';
        if (confirmed.state.signIn) return 'sign-in';
        if (!prepared) return 'source-busy';
        const ok = await port.play();
        return controller.signal.aborted || port.current()?.id !== id ? 'cancelled' : ok ? 'started' : 'failed';
      }).catch((): MixResult => controller.signal.aborted ? 'cancelled' : 'failed')
        .finally(() => { if (active?.controller === controller) active = undefined; });
      active = { controller, result };
      return result;
    },
  };
}

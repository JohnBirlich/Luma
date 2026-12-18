import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { ProviderCommandRequest, ProviderCommandResult } from '../shared/provider-command';
import { webItemUrl } from '../shared/web-site';
import type { WebBounds, WebSiteAction, WebSiteId, WebSiteState } from '../shared/web-site';

export interface WebSiteSession {
  id: number;
  site: WebSiteId;
  state: WebSiteState;
  resetting: boolean;
}

type Sessions = Partial<Record<WebSiteId, WebSiteSession>>;
const initial: WebSiteState = { phase: 'loading', host: '', back: false, signIn: false };
let nextView = 0;

/** One session per provider; switching the visible tab neither reassigns IDs nor stops sound. */
export function useWebSite(onClosed: (site: WebSiteId) => void, selected?: WebSiteId) {
  const api = window.luma?.webSite;
  const [sessions, setSessions] = useState<Sessions>({});
  const active = useRef<Sessions>({});
  const store = useCallback((site: WebSiteId, session?: WebSiteSession) => {
    const next = { ...active.current };
    if (session) next[site] = session;
    else delete next[site];
    active.current = next;
    setSessions(next);
  }, []);

  useLayoutEffect(() => {
    if (!api) return;
    const unsubscribe = api.onState((id, state) => {
      const session = Object.values(active.current).find((item) => item?.id === id);
      if (!session) return;
      if (state.phase === 'closed') {
        store(session.site);
        onClosed(session.site);
      } else store(session.site, { ...session, state });
    });
    return () => {
      unsubscribe();
      for (const session of Object.values(active.current)) {
        if (session) void api.close(session.id).catch(() => {});
      }
      active.current = {};
    };
  }, [api, onClosed, store]);

  const open = useCallback((site: WebSiteId, url?: string) => {
    if (!api) return;
    const target = url === undefined ? '' : webItemUrl(site, url);
    const previous = active.current[site];
    if (target === undefined || previous?.resetting || (previous && !target)) return;
    const id = previous?.id ?? ++nextView;
    if (!previous) store(site, { id, site, state: initial, resetting: false });
    const fail = () => {
      const session = active.current[site];
      if (session?.id === id) store(site, { ...session, state: { ...initial, phase: 'failed' } });
    };
    void api.open(id, site, target, null).then((ok) => { if (!ok) fail(); }, fail);
  }, [api, store]);

  const closeFor = useCallback((site: WebSiteId) => {
    const session = active.current[site];
    if (!api || !session) return;
    store(site);
    onClosed(site);
    void api.close(session.id).catch(() => {});
  }, [api, onClosed, store]);
  const close = useCallback(() => { if (selected) closeFor(selected); }, [closeFor, selected]);

  const layout = useCallback((id: number, bounds: WebBounds | null, foreground: boolean) => {
    void api?.layout(id, bounds, foreground).catch(() => {});
  }, [api]);

  const commandFor = useCallback((site: WebSiteId, action: WebSiteAction, fraction?: number) => {
    const session = active.current[site];
    return api && session && !session.resetting ? api.command(session.id, action, fraction).catch(() => false) : Promise.resolve(false);
  }, [api]);
  const command = useCallback((action: WebSiteAction, fraction?: number) =>
    selected ? commandFor(selected, action, fraction) : Promise.resolve(false), [commandFor, selected]);

  const trackedViews = useRef(new Map<string, { site: WebSiteId; id: number }>());
  const commandTrackedFor = useCallback(async (site: WebSiteId, action: WebSiteAction,
    fraction: number | undefined, request: ProviderCommandRequest): Promise<ProviderCommandResult> => {
    const session = active.current[site];
    if (!api || !session || session.resetting) return 'rejected';
    trackedViews.current.set(request.id, { site, id: session.id });
    try { return await api.commandTracked(session.id, action, fraction, request); }
    catch { return 'unconfirmed'; }
    finally { trackedViews.current.delete(request.id); }
  }, [api]);
  const cancelCommandFor = useCallback((site: WebSiteId, requestId: string) => {
    const target = trackedViews.current.get(requestId);
    if (target?.site === site) void api?.cancelCommand(target.id, requestId).catch(() => {});
  }, [api]);

  const reset = useCallback(async () => {
    const site = selected;
    if (!api || !site) return false;
    const session = active.current[site];
    if (!session || session.resetting) return false;
    store(site, { ...session, resetting: true });
    try { return await api.reset(session.id); }
    catch { return false; }
    finally {
      const current = active.current[site];
      if (current?.id === session.id) store(site, { ...current, resetting: false });
    }
  }, [api, selected, store]);

  return { view: selected ? sessions[selected] : undefined, sessions, open, close, closeFor, layout,
    command, commandFor, commandTrackedFor, cancelCommandFor, reset };
}

export type WebSiteController = ReturnType<typeof useWebSite>;

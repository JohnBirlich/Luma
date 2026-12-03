import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { WebBounds, WebSiteAction, WebSiteId, WebSiteState } from '../shared/web-site';

export interface WebSiteSession {
  id: number;
  site: WebSiteId;
  state: WebSiteState;
  resetting: boolean;
}

const initial: WebSiteState = { phase: 'loading', host: '', back: false, signIn: false };
let nextView = 0;

/**
 * Owns the guest of Яндекс Музыка or Spotify for as long as Luma runs, so switching to
 * another tab does not throw away a loading page or its login.
 */
export function useWebSite(onClosed: () => void) {
  const api = window.luma?.webSite;
  const [view, setView] = useState<WebSiteSession>();
  const active = useRef<WebSiteSession>(undefined);
  const store = useCallback((session?: WebSiteSession) => {
    active.current = session;
    setView(session);
  }, []);

  useLayoutEffect(() => {
    if (!api) return;
    const unsubscribe = api.onState((id, state) => {
      const session = active.current;
      if (session?.id !== id) return;
      if (state.phase === 'closed') { store(); onClosed(); }
      else store({ ...session, state });
    });
    return () => {
      unsubscribe();
      const session = active.current;
      active.current = undefined;
      if (session) void api.close(session.id).catch(() => {});
    };
  }, [api, onClosed, store]);

  const open = useCallback((site: WebSiteId) => {
    if (!api) return;
    const current = active.current;
    if (current?.site === site && current.state.phase !== 'failed') return;
    if (current) void api.close(current.id).catch(() => {});
    const id = ++nextView;
    store({ id, site, state: initial, resetting: false });
    void api.open(id, site, '', null).catch(() => {
      const session = active.current;
      if (session?.id === id) store({ ...session, state: { ...initial, phase: 'failed' } });
    });
  }, [api, store]);

  const close = useCallback(() => {
    const session = active.current;
    if (!api || !session) return;
    store();
    onClosed();
    void api.close(session.id).catch(() => {});
  }, [api, onClosed, store]);

  const layout = useCallback((id: number, bounds: WebBounds | null, foreground: boolean) => {
    void api?.layout(id, bounds, foreground).catch(() => {});
  }, [api]);

  const command = useCallback((action: WebSiteAction, fraction?: number) => {
    const session = active.current;
    return api && session && !session.resetting ? api.command(session.id, action, fraction).catch(() => false) : Promise.resolve(false);
  }, [api]);

  /** The sleep timer and any local track take the sound back from the site. */
  const pause = useCallback(() => {
    const session = active.current;
    if (!session?.state.track?.playing) return;
    void command('toggle');
  }, [command]);

  const reset = useCallback(() => {
    const session = active.current;
    if (!api || !session) return Promise.resolve(false);
    store({ ...session, resetting: true });
    const done = () => {
      const latest = active.current;
      if (latest?.id === session.id) store({ ...latest, state: initial, resetting: false });
    };
    return api.reset(session.id).then(done, done);
  }, [api, store]);

  return { view, open, close, layout, command, reset, pause };
}

export type WebSiteController = ReturnType<typeof useWebSite>;

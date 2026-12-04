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
    // The service that was on screen is not closed: the host parks its guest, and the
    // same page comes back where it was when the tab returns (a track may still play).
    if (current) void api.layout(current.id, null, false).catch(() => {});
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

  /** The sleep timer and any local track take the sound back from every site. */
  const pause = useCallback(() => {
    if (!api) return;
    void api.pause().catch(() => {});
  }, [api]);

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

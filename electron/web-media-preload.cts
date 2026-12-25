import electron = require('electron');

const { contextBridge } = electron;

/** Observe standard media APIs only; no stream addresses, storage, Electron APIs or IPC. */
function rememberGuestAudio() {
  if (window.top !== window || location.protocol !== 'https:' || location.port || !['music.yandex.ru', 'music.yandex.com', 'open.spotify.com', 'music.youtube.com', 'soundcloud.com', 'music.apple.com'].includes(location.hostname)) return;
  const playerPage = () => {
    let path: string;
    try { path = decodeURIComponent(location.pathname); } catch { return false; }
    if (/^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(?:login|log-in|signin|sign-in|signup|authorize|oauth|auth|callback|challenge|captcha)(?:\/|$)/iu.test(path)) return false;
    const params = new URLSearchParams(location.search);
    return location.hostname !== 'open.spotify.com' || params.get('fallback') !== 'getapp' || params.get('app_open_trigger') !== 'user_action';
  };
  if (!playerPage()) return;
  const session = navigator.mediaSession;
  if (session && typeof session.setActionHandler === 'function') {
    // Listen only to actions the site itself has registered for OS media controls.
    // The guest never gets an Electron API, session data, or any extra privileges.
    const handlers = new Map<'play' | 'seekto', MediaSessionActionHandler>();
    const setActionHandler = session.setActionHandler;
    session.setActionHandler = function (action, handler) {
      setActionHandler.call(this, action, handler);
      if (this !== session || (action !== 'play' && action !== 'seekto')) return;
      if (handler) handlers.set(action, handler);
      else handlers.delete(action);
    };
    Object.defineProperty(globalThis, '__lumaWebTransport', { value(action?: 'play' | 'seekto', seekTime?: number) {
      if (!playerPage()) return;
      if (!action) return { play: handlers.has('play'), seekto: handlers.has('seekto') };
      if (action !== 'play' && action !== 'seekto') return false;
      const handler = handlers.get(action);
      if (!handler) return false;
      if (action === 'seekto' && (typeof seekTime !== 'number' || !Number.isFinite(seekTime) || seekTime < 0 || seekTime >= 86_400)) return false;
      handler(action === 'seekto' ? { action, seekTime } : { action });
      return true;
    } });
  }
  let remembered: WeakRef<HTMLAudioElement> | undefined;
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    const result = play.call(this);
    if (playerPage() && this instanceof HTMLAudioElement) {
      // Only a successful audio start is observed, not a blocked autoplay attempt.
      void result.then(() => { if (playerPage()) remembered = new WeakRef(this); }, () => {});
    }
    return result;
  };
  Object.defineProperty(globalThis, '__lumaWebAudio', { value: () => playerPage() ? remembered?.deref() : undefined });
}

if (process.isMainFrame) {
  try { contextBridge.executeInMainWorld({ func: rememberGuestAudio }); } catch { /* The visible player probe remains usable. */ }
}

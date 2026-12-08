/**
 * Which documents belong to Luma itself. Everything else — a service pane, a redirected
 * guest, a framed page — is untrusted, so this predicate decides whether an IPC call is
 * answered and whether navigation is allowed at all.
 */
export const APP_ORIGIN = 'luma://app';

export function isAppPage(value: string, devOrigin?: string): boolean {
  try {
    const url = new URL(value);
    if (devOrigin) return url.origin === devOrigin && url.pathname === '/';
    return url.protocol === 'luma:' && url.hostname === 'app' && !url.port && !url.username && !url.password
      && (url.pathname === '/' || url.pathname === '/index.html');
  } catch {
    return false;
  }
}

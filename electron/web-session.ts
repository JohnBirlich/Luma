import type { Session } from 'electron';
import { lstatSync } from 'node:fs';
import { mkdir, open, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { WebSiteId } from '../src/shared/web-site.js';

type ResettableSession = Pick<Session, 'closeAllConnections' | 'clearStorageData' | 'clearAuthCache' | 'clearCache' | 'flushStorageData' | 'cookies'>;

export async function clearWebSession(session: ResettableSession) {
  await session.closeAllConnections();
  await session.clearStorageData();
  await session.clearAuthCache();
  await session.clearCache();
  session.flushStorageData();
  await session.cookies.flushStore();
  if ((await session.cookies.get({})).length !== 0) throw new Error('Session cookie data remains');
}

/** A reset interrupted by a crash must not revive the guest or its old session on restart. */
export class WebSessionResetMarkers {
  constructor(private readonly root: () => string) {}

  private file(site: WebSiteId) { return join(this.root(), `web-session-reset-${site}.pending`); }

  pending(site: WebSiteId) {
    try { lstatSync(this.file(site)); return true; }
    catch (error) { return (error as NodeJS.ErrnoException | undefined)?.code !== 'ENOENT'; }
  }

  async begin(site: WebSiteId) {
    await mkdir(this.root(), { recursive: true });
    const handle = await open(this.file(site), 'wx', 0o600).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error;
      return undefined;
    });
    try { if (handle) await handle.sync(); }
    finally { await handle?.close(); }
  }

  async finish(site: WebSiteId) {
    await rm(this.file(site), { force: true });
  }
}

import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { writeProfileFile } from './atomic-write.js';
import { DEFAULT_LABS, mergeLabSettings, readLabSettings } from '../src/shared/labs.js';
import type { LabSettings } from '../src/shared/labs.js';

const FILE_LIMIT = 8 * 1024;

/** Lab settings file: read once at startup, written when the settings change. */
export class DesktopLabs {
  private current: LabSettings = { ...DEFAULT_LABS, proxy: { ...DEFAULT_LABS.proxy } };
  private loading?: Promise<LabSettings>;
  private writes = Promise.resolve();

  constructor(private readonly path: () => string) {}

  get value() { return this.current; }

  load(): Promise<LabSettings> {
    this.loading ??= (async () => {
      try {
        const raw = await readFile(this.path(), 'utf8');
        if (raw.length <= FILE_LIMIT) this.current = readLabSettings(JSON.parse(raw));
      } catch { /* First run or an unreadable file: defaults are safe. */ }
      return this.current;
    })();
    return this.loading;
  }

  update(patch: unknown): Promise<LabSettings> {
    const operation = this.writes.then(async () => {
      await this.load();
      const next = mergeLabSettings(this.current, patch);
      const file = this.path();
      await mkdir(dirname(file), { recursive: true });
      await writeProfileFile(file, JSON.stringify(next));
      return this.current = next;
    });
    this.writes = operation.then(() => undefined, () => undefined);
    return operation;
  }
}

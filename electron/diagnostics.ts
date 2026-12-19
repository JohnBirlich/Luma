import { mkdir, readFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { writeProfileFile } from './atomic-write.js';
import type { AppInfo } from '../src/shared/app-info.js';
import { appendLog, logEntry, MAX_LOG_FILE_BYTES, readLog } from '../src/shared/diagnostics.js';
import type { DiagnosticSnapshot, LogEntry, LogValues, MainLogEvent } from '../src/shared/diagnostics.js';

export class DesktopDiagnostics {
  onChange?: () => void;
  private entries: LogEntry[] = [];
  private saved = true;
  private dirty = false;
  private timer?: ReturnType<typeof setTimeout>;
  private writes = Promise.resolve();

  private constructor(private file: string, private info: AppInfo, private system: string, private online: () => boolean) {}

  static async open(profile: string, info: AppInfo, system: string, online: () => boolean) {
    const journal = new DesktopDiagnostics(join(profile, 'logs', 'diagnostics.json'), info, system, online);
    try {
      await mkdir(dirname(journal.file), { recursive: true });
      const stats = await stat(journal.file);
      if (stats.isFile() && stats.size <= MAX_LOG_FILE_BYTES) journal.entries = readLog(await readFile(journal.file, 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') journal.saved = false;
    }
    return journal;
  }

  snapshot(): DiagnosticSnapshot {
    return {
      entries: this.entries,
      storage: this.saved ? 'file' : 'session',
      environment: {
        ...this.info,
        system: this.system,
        runtime: `Electron ${process.versions.electron} · Chromium ${process.versions.chrome} · Node.js ${process.versions.node}`,
        online: this.online(),
      },
    };
  }

  main(event: MainLogEvent, values?: LogValues) { this.record(logEntry(event, values, 'main')); }
  renderer(event: unknown, values: unknown) { this.record(logEntry(event, values, 'renderer')); }

  private record(entry?: LogEntry) {
    if (!entry) return;
    this.entries = appendLog(this.entries, entry);
    this.dirty = true;
    this.timer ??= setTimeout(() => { void this.flush(); }, 220);
    this.onChange?.();
  }

  clear() {
    this.flush();
    const operation = this.writes.then(async () => {
      try { await this.persist([]); }
      catch (error) {
        this.setSaved(false);
        throw error;
      }
      this.entries = [];
      this.saved = true;
      this.onChange?.();
      return this.snapshot();
    });
    this.writes = operation.then(() => undefined, () => undefined);
    return operation;
  }

  private async persist(entries: LogEntry[]) {
    await mkdir(dirname(this.file), { recursive: true });
    await writeProfileFile(this.file, JSON.stringify(entries));
  }

  private setSaved(saved: boolean) {
    if (this.saved === saved) return;
    this.saved = saved;
    this.onChange?.();
  }

  flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.dirty) return this.writes;
    this.dirty = false;
    this.writes = this.writes.then(async () => {
      try { await this.persist(this.entries); this.setSaved(true); }
      catch { this.setSaved(false); }
    });
    return this.writes;
  }
}

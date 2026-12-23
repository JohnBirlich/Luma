import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import type { EdgeCommand, EdgeSnapshot } from '../src/shared/edge-media.js';

const commands: readonly EdgeCommand[] = ['read','bind','unbind','play','pause','next','previous','seek'];
const maxBytes = 1_350_000;
const boundedInteger = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 2_000_000_000;

export class EdgeMedia {
  private child?: ChildProcessWithoutNullStreams;
  private active?: (value: EdgeSnapshot | null) => void;

  constructor(private readonly executable: string, private readonly launch = spawn) {}

  close() {
    this.active?.(null);
    const child = this.child;
    this.child = undefined;
    child?.kill();
  }

  private start() {
    const child = this.launch(this.executable, ['--stdio'], { windowsHide: true });
    this.child = child;
    let buffer = '';
    const drop = () => { if (this.child === child) this.close(); };
    child.on('error', drop);
    child.on('exit', drop);
    child.stdin.on('error', drop);
    child.stderr.resume();
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (this.child !== child) return;
      if (!this.active || buffer.length + chunk.length > maxBytes) { drop(); return; }
      buffer += chunk;
      if (!buffer.endsWith('\n')) return;
      try {
        const value: EdgeSnapshot = JSON.parse(buffer);
        if (!value || typeof value.available !== 'boolean' || !boundedInteger(value.revision) ||
          typeof value.title !== 'string' || typeof value.artist !== 'string' ||
          !Number.isFinite(value.position) || !Number.isFinite(value.duration)) { drop(); return; }
        if (value.art !== undefined && !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(value.art)) delete value.art;
        buffer = '';
        this.active(value);
      } catch { drop(); }
    });
    return child;
  }

  request(command: unknown, revision: unknown = -1, artRevision: unknown = -1, target: unknown = 0): Promise<EdgeSnapshot | null> {
    if (process.platform !== 'win32' || this.active || typeof command !== 'string' ||
      !commands.includes(command as EdgeCommand) ||
      (!(command === 'read' && revision === -1) && !boundedInteger(revision)) ||
      (artRevision !== -1 && !boundedInteger(artRevision)) ||
      typeof target !== 'number' || !Number.isFinite(target) || target < 0 || target > 86400) return Promise.resolve(null);
    const child = this.child ?? (command === 'read' ? this.start() : undefined);
    if (!child) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timeout = setTimeout(() => this.close(), 5500);
      this.active = (value) => { clearTimeout(timeout); this.active = undefined; resolve(value); };
      child.stdin.write([command, revision, artRevision, target.toFixed(3)].join(' ') + '\n');
    });
  }
}

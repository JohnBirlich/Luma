import { randomUUID } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';

export async function writeProfileFile(file: string, contents: string) {
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, contents, { encoding: 'utf8', mode: 0o600, flag: 'wx', flush: true });
    await rename(temp, file);
  } finally { await rm(temp, { force: true }).catch(() => {}); }
}

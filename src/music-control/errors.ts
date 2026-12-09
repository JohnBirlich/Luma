import type { MusicErrorCode, MusicResult } from './types.js';

/** A failure the core understood, as opposed to a thrown page script. */
export class MusicControlError extends Error {
  constructor(readonly code: MusicErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'MusicControlError';
  }
}

export const isAbort = (error: unknown) =>
  !!error && typeof error === 'object' && (error as { name?: unknown }).name === 'AbortError';

/**
 * Every path out of `execute` goes through here, so a rejected page script becomes a
 * coded result instead of an unhandled rejection that could take the command queue down.
 */
export function toResult(error: unknown, signal?: AbortSignal): MusicResult {
  if (error instanceof MusicControlError) return { ok: false, error: error.code, ...(error.message !== error.code ? { detail: error.message } : {}) };
  if (isAbort(error) || signal?.aborted) return { ok: false, error: 'cancelled' };
  return { ok: false, error: 'failed', ...(error instanceof Error && error.message ? { detail: error.message.slice(0, 120) } : {}) };
}

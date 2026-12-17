export interface ProviderCommandRequest {
  readonly id: string;
  readonly expiresAt: number;
}
export type ProviderCommandResult = 'applied' | 'unconfirmed' | 'rejected' | 'cancelled';

export function readProviderCommandRequest(value: unknown, now = Date.now()): ProviderCommandRequest | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { id, expiresAt } = value as Partial<ProviderCommandRequest>;
  if (typeof id !== 'string' || !/^[\w-]{1,80}$/u.test(id) ||
    !Number.isSafeInteger(expiresAt) || expiresAt! <= now || expiresAt! > now + 15_000) return undefined;
  return { id, expiresAt: expiresAt! };
}

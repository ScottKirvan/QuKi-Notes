export const FIRST_RETRY_MS = 30_000;
export const MAX_RETRY_MS = 5 * 60_000;
export const MAX_SWEEP_WAIT_MS = 60_000;

/**
 * Pause between attempts to self-destruct the open QuKi when its save is
 * blocked (a conflict or an error). The first block is reported, later ones are
 * silent; the pause doubles up to MAX_RETRY_MS. A different QuKi or a different
 * expiry time starts afresh.
 */
export function createOpenExpiryRetry() {
  let key: string | null = null;
  let retryAt = 0;
  let delay = FIRST_RETRY_MS;
  const keyOf = (id: string, expiresAt: number): string => `${expiresAt}\n${id}`;
  return {
    mayAttempt(id: string, expiresAt: number, now: number): boolean {
      return key !== keyOf(id, expiresAt) || now >= retryAt;
    },
    /** Returns true when this block should be reported to the user (the first for this QuKi and time). */
    blocked(id: string, expiresAt: number, now: number): boolean {
      const k = keyOf(id, expiresAt);
      const first = key !== k;
      if (first) delay = FIRST_RETRY_MS;
      else delay = Math.min(delay * 2, MAX_RETRY_MS);
      key = k;
      retryAt = now + delay;
      return first;
    },
    reset(): void {
      key = null;
    },
  };
}

/** How long to wait before the next sweep for a pending expiry; one already past (it failed to trash) is retried slowly, not at once. */
export function sweepWaitMs(atMs: number, now: number): number {
  if (atMs <= now) return FIRST_RETRY_MS;
  return Math.min(atMs - now + 100, MAX_SWEEP_WAIT_MS);
}

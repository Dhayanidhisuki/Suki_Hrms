/**
 * Retry for database errors that happen before a query reaches the server.
 *
 * On this network the database is reached through a VPN tunnel over Wi-Fi;
 * when it stalls for a moment Prisma fails with "Can't reach database server"
 * (P1001), "Timed out trying to connect" (P1002) or "Timed out fetching a new
 * connection from the connection pool" (P2024). In all three the query was
 * never sent, so running it again is safe — even for a write. Anything else
 * (including a connection dropped mid-query) is NOT retried: that query may
 * already have run.
 */

export const RETRYABLE_DB_CODES = new Set(['P1001', 'P1002', 'P2024']);

/** `code` on PrismaClientKnownRequestError; `errorCode` on PrismaClientInitializationError (first connect). */
const codeOf = (err: unknown): string | undefined => {
  if (!err || typeof err !== 'object') return undefined;
  const e = err as { code?: unknown; errorCode?: unknown };
  if (typeof e.code === 'string') return e.code;
  if (typeof e.errorCode === 'string') return e.errorCode;
  return undefined;
};

export function isRetryableDbError(err: unknown): boolean {
  const code = codeOf(err);
  if (code != null) return RETRYABLE_DB_CODES.has(code);
  // Failing to open the first connection throws PrismaClientInitializationError, often with
  // no code at all — it only ever happens while connecting, before any query ran.
  return err instanceof Error && err.name === 'PrismaClientInitializationError';
}

/**
 * Runs `fn`; on a not-yet-sent connection error waits and tries again
 * (default 2 more tries: after 400 ms, then 1.2 s). The last error is rethrown.
 */
export async function withDbRetry<T>(
  fn: () => Promise<T>,
  opts: { retries?: number; delaysMs?: number[]; onRetry?: (err: unknown, attempt: number) => void } = {}
): Promise<T> {
  const retries = opts.retries ?? 2;
  const delays = opts.delaysMs ?? [400, 1200];
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= retries || !isRetryableDbError(err)) throw err;
      opts.onRetry?.(err, attempt + 1);
      await new Promise((r) => setTimeout(r, delays[Math.min(attempt, delays.length - 1)]));
    }
  }
}

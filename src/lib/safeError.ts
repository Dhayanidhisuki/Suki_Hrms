/**
 * Error text that is safe to show in the browser (security audit 2026-11-07,
 * L2). Business errors thrown on purpose by this app ("Request is already
 * approved", "Payroll for this month is locked") pass through unchanged.
 * Database, driver and network errors — which carry table names, SQL,
 * server addresses and stack details — are logged on the server and replaced
 * with the caller's generic fallback.
 */
const INTERNAL = /prisma|invalid `|\b(select|insert|update|delete)\b.*\b(from|into|set)\b|sql ?server|tedious|econn|etimedout|enotfound|eai_again|socket|connection (?:is )?closed|login failed|unique constraint|foreign key|deadlock|timeout|at [\w.<>]+ \(|\.ts:\d+|node_modules/i;

export function safeErrorMessage(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const name = err.constructor?.name ?? '';
  if (/^Prisma/.test(name) || err.message.length > 300 || INTERNAL.test(err.message)) {
    console.error('[api] internal error hidden from the response:', err);
    return fallback;
  }
  return err.message;
}

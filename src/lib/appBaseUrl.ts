/**
 * The app's public base URL for links in emails (security audit 2026-11-07,
 * M1). Comes only from configuration — APP_BASE_URL, else NEXTAUTH_URL —
 * never from the request's Host header, which the sender controls.
 * Returns null when neither is set in production; in development it falls
 * back to http://localhost:3000.
 */
export function appBaseUrl(): string | null {
  for (const raw of [process.env.APP_BASE_URL, process.env.NEXTAUTH_URL]) {
    if (!raw) continue;
    try {
      const u = new URL(raw);
      if (u.protocol === 'https:' || u.protocol === 'http:') return u.origin;
    } catch { /* try the next one */ }
  }
  return process.env.NODE_ENV === 'production' ? null : 'http://localhost:3000';
}

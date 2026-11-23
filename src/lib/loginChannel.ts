/**
 * Login channel — where a login may sign in (Admin › Users › Login access,
 * 2026-11-23): the website, the HRMS mobile app, or both.
 *
 * The mobile app identifies itself on POST /api/auth/login with the header
 * `X-HRMS-Client: app`; every other sign-in counts as the web.
 */

export const LOGIN_CHANNELS = ['BOTH', 'WEB', 'APP'] as const;
export type LoginChannel = (typeof LOGIN_CHANNELS)[number];
export type RequestChannel = 'WEB' | 'APP';

export const LOGIN_CHANNEL_LABEL: Record<LoginChannel, string> = {
  BOTH: 'Web and App',
  WEB: 'Web only',
  APP: 'App only',
};

export const APP_CLIENT_HEADER = 'x-hrms-client';

/** Which channel this sign-in request comes from. */
export function requestChannel(headers: Headers): RequestChannel {
  return headers.get(APP_CLIENT_HEADER)?.trim().toLowerCase() === 'app' ? 'APP' : 'WEB';
}

/** Unknown / empty stored values behave as BOTH, so a bad value never locks anyone out. */
export function normalizeLoginChannel(v: string | null | undefined): LoginChannel {
  const up = (v ?? '').trim().toUpperCase();
  return (LOGIN_CHANNELS as readonly string[]).includes(up) ? (up as LoginChannel) : 'BOTH';
}

/** 'BOTH' → ['WEB', 'APP'] — for the Web / App toggle buttons on Admin › Users. */
export function channelParts(v: string | null | undefined): RequestChannel[] {
  const ch = normalizeLoginChannel(v);
  return ch === 'BOTH' ? ['WEB', 'APP'] : [ch];
}

/** ['WEB', 'APP'] → 'BOTH'; one picked → that one; none → null (not allowed). */
export function channelFromParts(parts: unknown): LoginChannel | null {
  const list = (Array.isArray(parts) ? parts : []).map((p) => String(p).toUpperCase());
  const web = list.includes('WEB');
  const app = list.includes('APP');
  return web && app ? 'BOTH' : web ? 'WEB' : app ? 'APP' : null;
}

/** null = allowed; otherwise the message to show. */
export function loginChannelError(allowed: string | null | undefined, from: RequestChannel): string | null {
  const ch = normalizeLoginChannel(allowed);
  if (ch === 'BOTH' || ch === from) return null;
  return ch === 'APP'
    ? 'This login works only in the HRMS mobile app.'
    : 'This login works only on the web. Sign in from a browser.';
}

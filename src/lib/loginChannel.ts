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

/** null = allowed; otherwise the message to show. */
export function loginChannelError(allowed: string | null | undefined, from: RequestChannel): string | null {
  const ch = normalizeLoginChannel(allowed);
  if (ch === 'BOTH' || ch === from) return null;
  return ch === 'APP'
    ? 'This login works only in the HRMS mobile app.'
    : 'This login works only on the web. Sign in from a browser.';
}

/**
 * Microsoft 365 mail: once the login token ages out, nodemailer asks for a new one.
 * Runs against the real nodemailer token code. Nothing is sent and no database is used.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { buildTransporter } from './mailTransport';
import type { MailConfig } from './mailConfig';

const CONFIG = {
  provider: 'MS365',
  ms365: { tenantId: 'tenant', clientId: 'client', clientSecret: 'secret', mailbox: 'no-reply@example.test' },
} as unknown as MailConfig;

interface OAuth2 {
  getToken: (renew: boolean, cb: (err: Error | null, token?: unknown) => void) => void;
  buildXOAuth2Token: (token: unknown) => string;
}

/** The XOAUTH2 login string nodemailer would send to the mail server, decoded. */
function loginString(transporter: unknown): Promise<string> {
  const oauth2 = (transporter as { transporter: { auth: { oauth2: OAuth2 } } }).transporter.auth.oauth2;
  return new Promise((resolve, reject) => {
    oauth2.getToken(false, (err, token) => (err ? reject(err) : resolve(Buffer.from(oauth2.buildXOAuth2Token(token), 'base64').toString())));
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('MS365 token renewal', () => {
  it('logs in with the renewed token after the first one has aged out', async () => {
    // expires_in 1 second is already "expired" here, because tokens are treated as expired 5 minutes early.
    const tokens = ['first-token', 'second-token', 'third-token'];
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ access_token: tokens.shift(), expires_in: 1 }), { status: 200 })));

    const login = await loginString(await buildTransporter(CONFIG));

    expect(login).toContain('auth=Bearer second-token');
    expect(login).not.toContain('[object Object]');
  });
});

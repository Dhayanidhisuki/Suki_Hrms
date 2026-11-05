/**
 * Shared outbound-mail transport factory.
 *
 * Two providers, chosen by the resolved MailConfig (lib/email/mailConfig.ts —
 * the saved Mail Server settings, else the environment):
 *   1. Microsoft 365 XOAUTH2 — the token comes from the client_credentials
 *      grant (scope https://outlook.office365.com/.default), is cached for its
 *      ~1 h lifetime, and nodemailer's provisionCallback renews it on expiry.
 *      SASL string: user=<mailbox>\x01auth=Bearer <token>\x01\x01 — that's what
 *      `auth.type: 'OAuth2'` produces.
 *   2. Classic SMTP — host / port / user / password.
 *
 * Neither configured → null, and callers keep their console-log fallback.
 */

import nodemailer, { type Transporter } from 'nodemailer';
import { resolveMailConfig, type MailConfig } from './mailConfig';

export { isMailConfigured, mailFrom } from './mailConfig';

type Ms365 = Extract<MailConfig, { provider: 'MS365' }>['ms365'];

interface TokenCache {
  token: string;
  expiresAt: number; // epoch ms
}

// One token / in-flight request per tenant+client, so changing the settings never reuses another app's token.
const tokenCache = new Map<string, TokenCache>();
const inflight = new Map<string, Promise<TokenCache>>();

const ms365Key = (m: Ms365) => `${m.tenantId}|${m.clientId}|${m.mailbox}`;

async function fetchMs365Token(m: Ms365): Promise<TokenCache> {
  const key = ms365Key(m);
  // Single-flight: concurrent sends share one token request.
  const running = inflight.get(key);
  if (running) return running;

  const p = (async () => {
    const res = await fetch(
      `https://login.microsoftonline.com/${m.tenantId}/oauth2/v2.0/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: m.clientId,
          client_secret: m.clientSecret,
          scope: 'https://outlook.office365.com/.default',
        }),
      }
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(`MS365 token request failed (${res.status}): ${json.error_description ?? json.error ?? 'unknown'}`);
    }
    // Refresh 5 min before the true expiry to survive clock skew / latency.
    return {
      token: json.access_token as string,
      expiresAt: Date.now() + (Number(json.expires_in ?? 3600) - 300) * 1000,
    };
  })().finally(() => { inflight.delete(key); });

  inflight.set(key, p);
  return p;
}

async function ms365AccessToken(m: Ms365): Promise<TokenCache> {
  const cached = tokenCache.get(ms365Key(m));
  if (cached && cached.expiresAt > Date.now()) return cached;
  const fresh = await fetchMs365Token(m);
  tokenCache.set(ms365Key(m), fresh);
  return fresh;
}

/** A transporter for exactly this config (used for sending, and by "Send test email"). */
export async function buildTransporter(config: MailConfig): Promise<Transporter> {
  if (config.provider === 'MS365') {
    const m = config.ms365;
    const initial = await ms365AccessToken(m);

    return nodemailer.createTransport({
      host: 'smtp.office365.com',
      port: 587,
      secure: false, // STARTTLS
      requireTLS: true,
      auth: {
        type: 'OAuth2',
        user: m.mailbox,
        accessToken: initial.token,
        expires: initial.expiresAt,
        // Called by nodemailer when the token ages out — fetch a fresh one.
        // nodemailer's callback takes the token and its expiry as separate arguments.
        provisionCallback: (_user: string, _renew: boolean, cb: (err: Error | null, accessToken?: string, expires?: number) => void) => {
          ms365AccessToken(m)
            .then((t) => cb(null, t.token, t.expiresAt))
            .catch((err) => cb(err instanceof Error ? err : new Error(String(err))));
        },
      } as never, // provisionCallback isn't in nodemailer's public auth typings
    });
  }

  const s = config.smtp;
  return nodemailer.createTransport({
    host: s.host,
    port: s.port,
    secure: s.secure,
    auth: s.user ? { user: s.user, pass: s.password ?? '' } : undefined,
  });
}

let cached: { signature: string; transporter: Transporter } | null = null;

const signatureOf = (c: MailConfig) =>
  JSON.stringify(c.provider === 'SMTP' ? [c.provider, c.smtp] : [c.provider, ms365Key(c.ms365), c.ms365.clientSecret]);

/**
 * Transporter, or null when no mail provider is configured. Built once per
 * distinct config and reused; a change of settings builds a new one. MS365
 * token renewal happens inside it.
 */
export async function getMailTransport(): Promise<Transporter | null> {
  const config = await resolveMailConfig();
  if (!config) return null;
  const signature = signatureOf(config);
  if (cached?.signature === signature) return cached.transporter;
  const transporter = await buildTransporter(config);
  cached = { signature, transporter };
  return transporter;
}

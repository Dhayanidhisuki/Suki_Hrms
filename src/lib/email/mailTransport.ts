/**
 * Shared outbound-mail transport factory.
 *
 * Two modes, picked automatically:
 *   1. Microsoft 365 XOAUTH2 — when MS365_TENANT_ID / MS365_CLIENT_ID /
 *      MS365_CLIENT_SECRET are set. The token comes from the client_credentials
 *      grant (scope https://outlook.office365.com/.default), is cached for its
 *      ~1 h lifetime, and nodemailer's provisionCallback renews it on expiry.
 *      SASL string: user=<mailbox>\x01auth=Bearer <token>\x01\x01 — that's what
 *      `auth.type: 'OAuth2'` produces.
 *   2. Classic SMTP — when SMTP_HOST is set (host/port/user/pass envs).
 *
 * Neither configured → null, and callers keep their console-log fallback.
 */

import nodemailer, { type Transporter } from 'nodemailer';

interface TokenCache {
  token: string;
  expiresAt: number; // epoch ms
}

let tokenCache: TokenCache | null = null;
let inflight: Promise<TokenCache> | null = null;
let cachedTransporter: Transporter | null = null;

export function isMs365Configured(): boolean {
  return Boolean(
    process.env.MS365_TENANT_ID &&
    process.env.MS365_CLIENT_ID &&
    process.env.MS365_CLIENT_SECRET &&
    (process.env.MS365_MAILBOX || process.env.SMTP_FROM)
  );
}

export function isMailConfigured(): boolean {
  return isMs365Configured() || Boolean(process.env.SMTP_HOST);
}

export function mailFrom(): string {
  return process.env.SMTP_FROM || process.env.MS365_MAILBOX || process.env.SMTP_USER || '';
}

async function fetchMs365Token(): Promise<TokenCache> {
  // Single-flight: concurrent sends share one token request.
  if (inflight) return inflight;

  inflight = (async () => {
    const res = await fetch(
      `https://login.microsoftonline.com/${process.env.MS365_TENANT_ID}/oauth2/v2.0/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: process.env.MS365_CLIENT_ID!,
          client_secret: process.env.MS365_CLIENT_SECRET!,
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
  })().finally(() => { inflight = null; });

  return inflight;
}

async function ms365AccessToken(): Promise<TokenCache> {
  if (tokenCache && tokenCache.expiresAt > Date.now()) return tokenCache;
  tokenCache = await fetchMs365Token();
  return tokenCache;
}

async function buildTransporter(): Promise<Transporter> {
  if (isMs365Configured()) {
    const mailbox = process.env.MS365_MAILBOX || process.env.SMTP_FROM!;
    const initial = await ms365AccessToken();

    return nodemailer.createTransport({
      host: 'smtp.office365.com',
      port: 587,
      secure: false, // STARTTLS
      requireTLS: true,
      auth: {
        type: 'OAuth2',
        user: mailbox,
        accessToken: initial.token,
        expires: initial.expiresAt,
        // Called by nodemailer when the token ages out — fetch a fresh one.
        provisionCallback: (_user: string, _renew: boolean, cb: (err: Error | null, token?: { accessToken: string; expires: number }) => void) => {
          ms365AccessToken()
            .then((t) => cb(null, { accessToken: t.token, expires: t.expiresAt }))
            .catch((err) => cb(err instanceof Error ? err : new Error(String(err))));
        },
      } as never, // provisionCallback isn't in nodemailer's public auth typings
    });
  }

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
      : undefined,
  });
}

/**
 * Transporter, or null when no mail provider is configured. The transporter
 * is built once and reused; MS365 token renewal happens inside it.
 */
export async function getMailTransport(): Promise<Transporter | null> {
  if (!isMailConfigured()) return null;
  if (cachedTransporter) return cachedTransporter;
  cachedTransporter = await buildTransporter();
  return cachedTransporter;
}

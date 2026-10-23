/**
 * Which mail provider the app sends through, and its settings.
 *
 * Resolution order:
 *   1. The active row of MailSettings (Admin → Email Configuration → Mail
 *      Server) — secrets are stored encrypted (lib/crypto.ts).
 *   2. The environment: MS365_* (XOAUTH2) or SMTP_HOST / SMTP_* — as before.
 * Neither → null, and senders keep their "mail not configured" behaviour.
 *
 * Cached for a short time so every email does not hit the database; saving
 * the settings calls invalidateMailConfig().
 */

import { prisma } from '@/lib/prisma';
import { tryDecryptField } from '@/lib/crypto';

export type MailConfig =
  | {
      provider: 'SMTP';
      source: 'database' | 'environment';
      from: string;
      smtp: { host: string; port: number; secure: boolean; user: string | null; password: string | null };
    }
  | {
      provider: 'MS365';
      source: 'database' | 'environment';
      from: string;
      ms365: { tenantId: string; clientId: string; clientSecret: string; mailbox: string };
    };

const TTL_MS = 30_000;
let cache: { at: number; value: MailConfig | null } | null = null;

export function invalidateMailConfig(): void {
  cache = null;
}

/** "Name <address>" when a display name is set, else the bare address. */
export function formatFrom(name: string | null | undefined, address: string | null | undefined): string {
  const addr = (address ?? '').trim();
  const n = (name ?? '').trim();
  return n && addr ? `${n.replace(/["<>]/g, '')} <${addr}>` : addr;
}

function fromEnvironment(): MailConfig | null {
  const e = process.env;
  if (e.MS365_TENANT_ID && e.MS365_CLIENT_ID && e.MS365_CLIENT_SECRET && (e.MS365_MAILBOX || e.SMTP_FROM)) {
    const mailbox = (e.MS365_MAILBOX || e.SMTP_FROM)!;
    return {
      provider: 'MS365',
      source: 'environment',
      from: e.SMTP_FROM || mailbox,
      ms365: { tenantId: e.MS365_TENANT_ID, clientId: e.MS365_CLIENT_ID, clientSecret: e.MS365_CLIENT_SECRET, mailbox },
    };
  }
  if (e.SMTP_HOST) {
    return {
      provider: 'SMTP',
      source: 'environment',
      from: e.SMTP_FROM || e.SMTP_USER || '',
      smtp: {
        host: e.SMTP_HOST,
        port: Number(e.SMTP_PORT ?? 587),
        secure: e.SMTP_SECURE === 'true',
        user: e.SMTP_USER || null,
        password: e.SMTP_PASSWORD ?? null,
      },
    };
  }
  return null;
}

type Row = NonNullable<Awaited<ReturnType<typeof prisma.mailSettings.findFirst>>>;

/** The config a saved row describes, or null when it is incomplete or its secret cannot be read. */
export function configFromRow(row: Row): MailConfig | null {
  if (row.provider === 'SMTP' && row.smtpHost) {
    const password = row.smtpPasswordEnc ? tryDecryptField(row.smtpPasswordEnc) : null;
    // A stored password that cannot be decrypted (ENCRYPTION_KEY changed) must not silently send unauthenticated.
    if (row.smtpPasswordEnc && password === null) return null;
    return {
      provider: 'SMTP',
      source: 'database',
      from: formatFrom(row.fromName, row.fromAddress) || row.smtpUser || '',
      smtp: { host: row.smtpHost, port: row.smtpPort ?? 587, secure: row.smtpSecure, user: row.smtpUser || null, password },
    };
  }
  if (row.provider === 'MS365' && row.ms365TenantId && row.ms365ClientId && row.ms365ClientSecretEnc && row.ms365Mailbox) {
    const clientSecret = tryDecryptField(row.ms365ClientSecretEnc);
    if (!clientSecret) return null;
    return {
      provider: 'MS365',
      source: 'database',
      from: formatFrom(row.fromName, row.fromAddress || row.ms365Mailbox),
      ms365: { tenantId: row.ms365TenantId, clientId: row.ms365ClientId, clientSecret, mailbox: row.ms365Mailbox },
    };
  }
  return null;
}

/** The provider to send through right now, or null when mail is not set up. */
export async function resolveMailConfig(): Promise<MailConfig | null> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  let value: MailConfig | null = null;
  try {
    const row = await prisma.mailSettings.findFirst({ where: { isActive: true, provider: { not: 'NONE' } }, orderBy: { id: 'asc' } });
    value = row ? configFromRow(row) : null;
  } catch (e) {
    // The table may not be migrated yet — fall back to the environment rather than breaking every email.
    console.warn('[mail] could not read MailSettings, using environment config:', e instanceof Error ? e.message : e);
  }
  value ??= fromEnvironment();
  cache = { at: Date.now(), value };
  return value;
}

export async function isMailConfigured(): Promise<boolean> {
  return (await resolveMailConfig()) !== null;
}

/** The From header — the saved sender, else the environment's. */
export async function mailFrom(): Promise<string> {
  return (await resolveMailConfig())?.from ?? '';
}

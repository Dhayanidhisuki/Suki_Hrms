/**
 * GET /api/admin/mail-settings — the saved outgoing-mail settings (never the
 *     secrets: only whether each is set) and which provider is in effect right
 *     now (saved settings, else the SMTP_* / MS365_* environment).
 * PUT /api/admin/mail-settings — save them. A blank password / client secret
 *     keeps the stored one; secrets are encrypted with ENCRYPTION_KEY.
 *
 * Company-scoped single row (companyId @unique), read by every module's email
 * sender (lib/email/mailConfig.ts). GET is platform.notification.view, PUT is
 * platform.notification.admin — the same pair as the other notification channels.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { encryptField } from '@/lib/crypto';
import { invalidateMailConfig, resolveMailConfig } from '@/lib/email/mailConfig';
import { safeErrorMessage } from '@/lib/safeError';

const text = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => v || null);

const schema = z.object({
  provider: z.enum(['NONE', 'SMTP', 'MS365']),
  fromName: text(100),
  fromAddress: text(200),
  smtpHost: text(200),
  smtpPort: z.coerce.number().int().min(1).max(65535).optional().nullable(),
  smtpSecure: z.boolean().optional().default(false),
  smtpUser: text(200),
  smtpPassword: z.string().max(500).optional().nullable(),
  ms365TenantId: text(100),
  ms365ClientId: text(100),
  ms365ClientSecret: z.string().max(500).optional().nullable(),
  ms365Mailbox: text(200),
});

const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

async function view(companyId: number) {
  const row = await prisma.mailSettings.findUnique({ where: { companyId } });
  const effective = await resolveMailConfig();
  return {
    provider: row?.provider ?? 'NONE',
    fromName: row?.fromName ?? '',
    fromAddress: row?.fromAddress ?? '',
    smtpHost: row?.smtpHost ?? '',
    smtpPort: row?.smtpPort ?? 587,
    smtpSecure: row?.smtpSecure ?? false,
    smtpUser: row?.smtpUser ?? '',
    smtpPassword: '',
    hasSmtpPassword: Boolean(row?.smtpPasswordEnc),
    ms365TenantId: row?.ms365TenantId ?? '',
    ms365ClientId: row?.ms365ClientId ?? '',
    ms365ClientSecret: '',
    hasMs365ClientSecret: Boolean(row?.ms365ClientSecretEnc),
    ms365Mailbox: row?.ms365Mailbox ?? '',
    lastTestAt: row?.lastTestAt ?? null,
    lastTestOk: row?.lastTestOk ?? null,
    lastTestError: row?.lastTestError ?? null,
    updatedAt: row?.updatedAt ?? null,
    effective: effective
      ? { configured: true, source: effective.source, provider: effective.provider, from: effective.from }
      : { configured: false, source: null, provider: null, from: null },
  };
}

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'platform.notification.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  return NextResponse.json(await view(scope.companyId));
}

export async function PUT(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'platform.notification.admin');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const d = parsed.data;
  const existing = await prisma.mailSettings.findUnique({ where: { companyId: scope.companyId } });

  // What each provider needs before it can be switched on.
  const problems: string[] = [];
  if (d.fromAddress && !EMAIL_RE.test(d.fromAddress)) problems.push('The "From" address is not a valid email address.');
  if (d.provider === 'SMTP') {
    if (!d.smtpHost) problems.push('SMTP host is required.');
    if (!d.fromAddress && !d.smtpUser) problems.push('Enter a "From" address (or an SMTP user to send as).');
    if (d.smtpUser && !d.smtpPassword?.trim() && !existing?.smtpPasswordEnc) problems.push('SMTP password is required when a user is set.');
  }
  if (d.provider === 'MS365') {
    if (!d.ms365TenantId) problems.push('Tenant ID is required.');
    if (!d.ms365ClientId) problems.push('Client ID is required.');
    if (!d.ms365Mailbox || !EMAIL_RE.test(d.ms365Mailbox)) problems.push('A valid sender mailbox is required.');
    if (!d.ms365ClientSecret?.trim() && !existing?.ms365ClientSecretEnc) problems.push('Client secret is required.');
  }
  if (problems.length) return NextResponse.json({ error: problems.join(' ') }, { status: 400 });

  let smtpPasswordEnc = existing?.smtpPasswordEnc ?? null;
  let ms365ClientSecretEnc = existing?.ms365ClientSecretEnc ?? null;
  try {
    if (d.smtpPassword?.trim()) smtpPasswordEnc = encryptField(d.smtpPassword);
    if (d.ms365ClientSecret?.trim()) ms365ClientSecretEnc = encryptField(d.ms365ClientSecret);
  } catch (e) {
    return NextResponse.json({ error: safeErrorMessage(e, 'Could not encrypt the credentials') }, { status: 500 });
  }
  // A user-less SMTP relay has no password to keep.
  if (d.provider === 'SMTP' && !d.smtpUser) smtpPasswordEnc = null;

  const data = {
    provider: d.provider,
    isActive: d.provider !== 'NONE',
    fromName: d.fromName,
    fromAddress: d.fromAddress,
    smtpHost: d.smtpHost,
    smtpPort: d.smtpPort ?? null,
    smtpSecure: d.smtpSecure,
    smtpUser: d.smtpUser,
    smtpPasswordEnc,
    ms365TenantId: d.ms365TenantId,
    ms365ClientId: d.ms365ClientId,
    ms365ClientSecretEnc,
    ms365Mailbox: d.ms365Mailbox,
    // Changed settings invalidate the last test result.
    lastTestAt: null,
    lastTestOk: null,
    lastTestError: null,
    updatedByUserId: Number(request.headers.get('x-user-id')) || null,
  };
  await prisma.mailSettings.upsert({
    where: { companyId: scope.companyId },
    create: { ...data, companyId: scope.companyId },
    update: data,
  });
  invalidateMailConfig();

  return NextResponse.json(await view(scope.companyId));
}

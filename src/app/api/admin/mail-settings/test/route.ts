/**
 * POST /api/admin/mail-settings/test  { to }
 *
 * Connects to the mail provider in effect (saved settings, else environment),
 * then sends a short test message to `to` — so a wrong host, password or
 * mailbox shows here instead of as a failed offer email later. The outcome is
 * stored on the saved settings row (when that is what is in effect).
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { invalidateMailConfig, resolveMailConfig } from '@/lib/email/mailConfig';
import { buildTransporter } from '@/lib/email/mailTransport';
import { safeErrorMessage } from '@/lib/safeError';

const bodySchema = z.object({ to: z.string().trim().email('Enter a valid email address to send the test to.') });
const TIMEOUT_MS = 30_000;

function withTimeout<T>(p: Promise<T>): Promise<T> {
  return Promise.race([
    p,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('The mail server did not respond within 30 seconds.')), TIMEOUT_MS)),
  ]);
}

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'platform.notification.admin');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Validation failed' }, { status: 400 });

  invalidateMailConfig();
  const config = await resolveMailConfig();
  if (!config) {
    return NextResponse.json({ error: 'No mail server is set up yet — save the Mail Server settings first.' }, { status: 409 });
  }

  let ok = true;
  let error: string | null = null;
  try {
    const transporter = await withTimeout(buildTransporter(config));
    await withTimeout(transporter.verify());
    await withTimeout(
      transporter.sendMail({
        from: config.from,
        to: parsed.data.to,
        subject: 'Test email from HRMS',
        text: 'This is a test email from HRMS. Your mail server settings work — recruitment emails (offers, interviews, joining) will be delivered through them.',
      }),
    );
  } catch (e) {
    ok = false;
    error = (safeErrorMessage(e, 'Test failed')).slice(0, 500);
  }

  if (config.source === 'database') {
    await prisma.mailSettings
      .update({ where: { companyId: scope.companyId }, data: { lastTestAt: new Date(), lastTestOk: ok, lastTestError: error } })
      .catch(() => {});
  }

  return ok
    ? NextResponse.json({ ok: true, message: `Test email sent to ${parsed.data.to} via ${config.provider === 'MS365' ? 'Microsoft 365' : 'SMTP'}.` })
    : NextResponse.json({ ok: false, error }, { status: 502 });
}

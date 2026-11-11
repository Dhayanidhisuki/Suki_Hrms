/**
 * POST /api/masters/mail-templates/branding/test   Body: { to }
 *   Sends the sample mail in the company's saved branding to one address, so
 *   the admin can check it in Outlook / Gmail.
 *
 * Masters → Mail Templates. Permission: masters.definition.edit (POST).
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { isMailConfigured } from '@/lib/email/mailTransport';
import { sendEmail } from '@/lib/email/sendEmail';
import { brandedMail, getMailBrand } from '@/lib/email/branding';
import { SAMPLE_MAIL } from '@/lib/email/branding-input';

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const body = await request.json().catch(() => null);
  const to = typeof body?.to === 'string' ? body.to.trim() : '';
  if (!EMAIL.test(to)) return NextResponse.json({ error: 'Enter a valid email address' }, { status: 400 });
  if (!(await isMailConfigured())) {
    return NextResponse.json({ error: 'Mail server not configured — set it up in Admin → Email Configuration' }, { status: 400 });
  }

  const brand = await getMailBrand(scope.companyId);
  const mail = await brandedMail(scope.companyId, { heading: SAMPLE_MAIL.heading, body: SAMPLE_MAIL.body(brand.signatureName, brand.companyName) });
  const res = await sendEmail({
    to,
    subject: SAMPLE_MAIL.subject,
    text: mail.text,
    html: mail.html,
    attachments: mail.attachments,
    ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
  });
  if (!res.ok) return NextResponse.json({ error: `Mail failed: ${res.error}` }, { status: 502 });
  return NextResponse.json({ ok: true });
}

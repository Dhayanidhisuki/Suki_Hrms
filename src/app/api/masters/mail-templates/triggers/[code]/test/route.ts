/**
 * POST /api/masters/mail-templates/triggers/:code/test   Body: { to, subject, heading, body }
 *   Sends the draft on screen, with sample values, to one address so the admin
 *   can check it in Outlook / Gmail. The subject is marked "[Test]".
 *
 * Masters → Mail Templates. Permission: masters.definition.edit (POST).
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { isMailConfigured } from '@/lib/email/mailTransport';
import { sendEmail } from '@/lib/email/sendEmail';
import { previewTrigger } from '@/lib/email/mail-triggers';

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

export async function POST(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { code } = await params;
  const body = await request.json().catch(() => null);
  const to = typeof body?.to === 'string' ? body.to.trim() : '';
  if (!EMAIL.test(to)) return NextResponse.json({ error: 'Enter a valid email address' }, { status: 400 });
  if (!(await isMailConfigured())) {
    return NextResponse.json({ error: 'Mail server not configured — set it up in Admin → Email Configuration' }, { status: 400 });
  }

  const out = await previewTrigger(scope.companyId, code, {
    subject: String(body.subject ?? ''), heading: String(body.heading ?? ''), body: String(body.body ?? ''),
  }, { forInbox: true });
  if ('error' in out) return NextResponse.json(out, { status: 404 });

  // A test goes only to the address typed — never to the trigger's CC / BCC.
  const res = await sendEmail({
    to,
    subject: `[Test] ${out.subject}`,
    text: out.text,
    html: out.html,
    attachments: [...(out.qrPng ? [{ filename: 'qr.png', content: out.qrPng, contentType: 'image/png', cid: 'qr' }] : []), ...out.attachments],
    ...(out.replyTo ? { replyTo: out.replyTo } : {}),
  });
  if (!res.ok) return NextResponse.json({ error: `Mail failed: ${res.error}` }, { status: 502 });
  return NextResponse.json({ ok: true });
}

/**
 * POST /api/masters/mail-templates/triggers/:code/test
 *   Body: { to, subject, heading, body, includeCopies?, cc?, bcc?, ccEmployeeIds?, bccEmployeeIds? }
 *   Sends the draft on screen, with sample values, to one address so the admin
 *   can check it in Outlook / Gmail. The subject is marked "[Test]".
 *   With includeCopies, the CC / BCC on screen get it too — picked employees at
 *   their official email, plus typed addresses — exactly as a real mail would.
 *   → { ok, cc, bcc } (the addresses it actually went to).
 *
 * Masters → Mail Templates. Permission: masters.definition.edit (POST).
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { isMailConfigured } from '@/lib/email/mailTransport';
import { sendEmail } from '@/lib/email/sendEmail';
import { previewTrigger } from '@/lib/email/mail-triggers';
import { joinIds, resolveCopy } from '@/lib/email/copy-recipients';

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

const ids = (v: unknown): number[] => (Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n) && n > 0) : []);

/** Typed addresses, keeping only well-formed ones. */
const typed = (v: unknown): string => String(v ?? '').split(',').map((s) => s.trim()).filter((s) => EMAIL.test(s)).join(', ');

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

  // CC / BCC only when asked — by default a test goes to the typed address alone.
  // Employees are checked against the company inside resolveCopy.
  const includeCopies = body.includeCopies === true;
  const cc = includeCopies ? await resolveCopy(scope.companyId, typed(body.cc), joinIds(ids(body.ccEmployeeIds))) : undefined;
  const bcc = includeCopies ? await resolveCopy(scope.companyId, typed(body.bcc), joinIds(ids(body.bccEmployeeIds))) : undefined;

  const res = await sendEmail({
    to,
    ...(cc ? { cc } : {}),
    ...(bcc ? { bcc } : {}),
    subject: `[Test] ${out.subject}`,
    text: out.text,
    html: out.html,
    attachments: [...(out.qrPng ? [{ filename: 'qr.png', content: out.qrPng, contentType: 'image/png', cid: 'qr' }] : []), ...out.attachments],
    ...(out.replyTo ? { replyTo: out.replyTo } : {}),
  });
  if (!res.ok) return NextResponse.json({ error: `Mail failed: ${res.error}` }, { status: 502 });
  return NextResponse.json({ ok: true, cc: cc ?? null, bcc: bcc ?? null });
}

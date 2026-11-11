/**
 * POST /api/workforce/attendance/mail-schedule/test   Body: { kind, to }
 *   Sends one sample of each mail in the chosen run to `to` only (subject
 *   marked [Test]), built from today's real attendance. Employees and HR
 *   recipients get nothing. Recorded in the run history as a test.
 *
 * Permission: workforce.attendance.edit.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { isMailConfigured } from '@/lib/email/mailTransport';
import { MAIL_KINDS, isEmail, sendTest, type MailKind } from '@/lib/attendanceMail/send';

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const body = await request.json().catch(() => null);
  const kind = body?.kind as MailKind;
  const to = typeof body?.to === 'string' ? body.to.trim() : '';
  if (!MAIL_KINDS.includes(kind)) return NextResponse.json({ error: 'Unknown mail' }, { status: 400 });
  if (!isEmail(to)) return NextResponse.json({ error: 'Enter a valid email address' }, { status: 400 });
  if (!(await isMailConfigured())) {
    return NextResponse.json({ error: 'Mail server not configured — set it up in Admin → Email Configuration' }, { status: 400 });
  }

  try {
    const r = await sendTest(scope.companyId, kind, to, Number(request.headers.get('x-user-id')) || null);
    if (r.sent === 0) return NextResponse.json({ error: r.error ? `Mail failed: ${r.error}` : 'Nothing to send — check the recipients' }, { status: 502 });
    return NextResponse.json({ ok: true, sent: r.sent, failed: r.failed });
  } catch (err) {
    console.error('[attendance-mail] test failed', err);
    return NextResponse.json({ error: 'Could not send the test mail' }, { status: 500 });
  }
}
